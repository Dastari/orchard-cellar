import { readFileSync } from 'node:fs';
import { Identity } from 'spacetimedb';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import * as sim from '@orchard/sim';
import { STROKES_AT_ONCE, bootstrapMachineCatalogue, createWorks, emptyMachine, groundAt, machineCatalogue, machineObstacles, nextStroke, readWorks, writeWorks } from '@orchard/sim/automation';
import { accountOf, characterOf, playAsCharacters, playedCharacter, sameAccount } from './account-characters.js';
import { key as railKey } from '@orchard/sim/railway';
import * as characterSpells from './character-spells.js';
import * as industry from './industry-experience.js';
import { applyPlayerWorkshopCommand, workshopTerrain, type WorkshopStore } from './workshop.js';
import * as visitors from './workshop-visitors.js';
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
    player_position: table([{ identity: character, spaceId: FARM, x: 0, y: 0, chunkX: 0, chunkY: 0 }]), space_portal: table(), player_seat: table(), rail_rider: table(), rail_network: table(),
    player_stats: table([{ identity: character, healthCenti: 100 }]), world_clock: table([{ id: 0, authorityTick: 5n }]), workshop: table(saved),
    active_placeable: table([{ identity: character, placeableId: 31n }]), station_fire: table([{ placeableId: 31n, status: 'working' }]),
    spell_book: table([{ identity: SECOND, learned: true }]), character_spell: table(), player_container_cell: table(),
    player_industry: table(), account_character: table(), player_public: table([{ identity: character, online: true }]), workshop_stroke: table(),
  };
  const schema = { reducer: (_: unknown, run: never) => run, view: (_: unknown, _type: unknown, run: never) => run, clientConnected: () => undefined, clientDisconnected: () => undefined };
  playAsCharacters(schema);
  const deps: Record<string, unknown> = {
    ...sim, ...characterSpells, ...industry, industryDependencies: { contentRegistry: () => sim.bootstrapContentRegistry(), ranks: () => ({}), grantSkillExperience: () => undefined },
    playerSkillRanks: () => ({}),
    Identity, SenderError: Error, accountOf, sameAccount, spacetimedb: schema, t: new Proxy({}, { get: () => () => null }), station_fire: {},
    railKey, createWorks, writeWorks, readWorks, groundAt, workshopTerrain, applyPlayerWorkshopCommand, machineCatalogue, contentRegistry: () => sim.bootstrapContentRegistry(),
    homesteadForSpace: () => home, railMember: () => true, requireAuthorizedSender: () => undefined, mountedNpcFor: () => null, handsOccupiedFor: () => false,
    requireCombatActionReady: () => undefined, effectiveSpaceAdminBoolean: () => true, requirePersistentInventoryAvailable: () => undefined,
    loadPlayerInventory: (_: unknown, identity: Identity) => { expect(identity.isEqual(character)).toBe(true); return bag; },
    carriedPickupContainer: (inventory: unknown) => inventory, writeCarriedPickupContainer: (_: unknown, _inventory: unknown, _before: unknown, after: typeof bag) => { bag = after; },
    // what serverRailway knows about the place
    home, plot: true, spaceId: FARM, loaded: () => true, check: () => false, state: { network: {} }, collision: openGround, waterCollisionForSpace: () => openGround,
    ...visitors, machineObstacles, playedCharacter, pedestrians: [], activeSpaceDefinition: () => ({ sizeTiles: 128 }), collisionForSpace: () => openGround, nextStroke, STROKES_AT_ONCE,
    saveWorkshop: (row: Row) => { saved.splice(0, saved.length, { spaceId: FARM, automated: false, ...row }); },
  };
  const text = ['homesteadMemberId', 'homesteadRoleFor', 'requireWorldModificationReady', 'requireWorldModificationAuthorized', 'closesLastWayOut', 'workshopAction', 'ownWorkshop', 'workshopVisit', 'visitedWorkshop', 'visitedMachine', 'ownOpenStationFire', 'ownSpells']
    .map((name) => named(name)?.getText(file) ?? '').join('\n').replaceAll('export const ', 'const ');
  const code = ts.transpileModule(`function serverRailway(ctx) { ${workshopStoreText()}\nreturn { workshopStore: position => ({ ...workshopStore(position), commit: saveWorkshop }) }; }\n${text}\nfunction arrive(ctx) { ${handOut('ensureLearnedSpells')} }
    return { workshopAction, ownWorkshop, visitedWorkshop, visitedMachine, ownOpenStationFire, ownSpells, arrive, requireWorldModificationAuthorized, homesteadRoleFor, serverRailway };`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  Object.assign(declared, new Function(...Object.keys(deps), code)(...Object.values(deps)));
  let millis = 1_000_000;
  const context = () => ({ sender: account, senderAuth: { jwt: null }, db, timestamp: { microsSinceUnixEpoch: BigInt(millis) * 1000n } });
  return { db, saved, declared, context, wait: (ms: number) => { millis += ms; }, bag: () => bag, position: () => db.player_position.rows[0]!,
    send: (command: Row) => declared['workshopAction']!(context(), { commandJson: JSON.stringify({ revision: 0, ...command }) }),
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
    expect(w.place).toThrow('Workshop place failed: rights'); expect(w.saved).toEqual([]);
    expect(() => w.declared['requireWorldModificationAuthorized']!(w.context(), w.position())).toThrow('homestead_owner_required');
    const railway = (w.declared['serverRailway'] as (ctx: unknown) => { workshopStore(position: Row): WorkshopStore })(w.context());
    expect(railway.workshopStore(w.position()).site.actor).not.toBe(ACCOUNT.toHexString());
  });
});

describe('a visitor in the workshop of another account', () => {
  const machines = bootstrapMachineCatalogue(), BY = 3;
  /** A hand mill, and a bin with planks, that a character of the owner built. */
  function visit(role?: string) {
    const w = world(STRANGER, STRANGER), works = createWorks(ACCOUNT.toHexString(), 5);
    works.revision = 2;
    works.skills = { [BY]: { crank: 1 } };
    works.machines = [
      { ...emptyMachine({ id: 1, kind: 'hand_mill', spaceId: FARM, tileX: 1, tileY: 0, direction: 'east', by: BY }), input: [{ kind: 'wood', count: 1 }] },
      { ...emptyMachine({ id: 2, kind: 'bin', spaceId: FARM, tileX: 2, tileY: 0, direction: 'east', by: BY }), input: [{ kind: 'plank', count: 9 }] },
    ];
    w.saved.push({ spaceId: FARM, automated: true, sleeping: true, lastTick: 5n, receipt: 'the last command of the owner', stateJson: writeWorks(works) });
    if (role) w.db.homestead_guest.rows.push({ id: `${FARM}:${STRANGER.toHexString()}`, role });
    return { ...w, works: () => readWorks(String(w.saved[0]!['stateJson']), machines, 0) };
  }
  it('sees what stands there and what is in it, and nothing about the account', () => {
    const w = visit(), layout = w.declared['visitedWorkshop']!(w.context()) as Row[], lines = w.declared['visitedMachine']!(w.context()) as Row[];
    expect(layout).toMatchObject([{ spaceId: FARM, revision: 2, automated: true, role: 'visitor' }]);
    expect(lines).toEqual([{ spaceId: FARM, id: 1, stateJson: '{"i":[["wood",1]]}' }, { spaceId: FARM, id: 2, stateJson: '{"i":[["plank",9]]}' }]);
    const seen = JSON.stringify([layout, lines], (_, value: unknown) => typeof value === 'bigint' ? String(value) : value);
    for (const secret of [ACCOUNT.toHexString(), 'receipt', 'last command', '"by"']) expect(seen).not.toContain(secret);
    expect(w.declared['ownWorkshop']!(w.context())).toEqual([]);
    // The owner gets the same cheap lines, and nobody sees a workshop from elsewhere.
    const own = world(ACCOUNT, SECOND); own.saved.push(...w.saved);
    expect(own.declared['visitedWorkshop']!(own.context())).toEqual([{ ...layout[0], role: 'owner' }]);
    expect(own.declared['visitedMachine']!(own.context())).toEqual(lines);
    expect(world(ACCOUNT, SECOND).declared['visitedWorkshop']!(own.context())).toMatchObject([{ role: 'owner' }]);
    w.position()['spaceId'] = 99;
    expect(w.declared['visitedWorkshop']!(w.context())).toEqual([]);
  });
  it('loads from its own bag and turns the crank, without getting in the way of the owner', () => {
    const w = visit();
    w.send({ op: 'deposit', id: 1, kind: 'wood', count: 2 });
    expect(w.bag().slots[0]).toEqual({ itemKind: 'wood', quantity: 18 });
    w.send({ op: 'crank', id: 1 });
    expect(w.works()).toMatchObject({ revision: 2, machines: [{ input: [{ kind: 'wood', count: 3 }], progress: 4_000 }, {}] });
    expect(w.saved[0]!['receipt']).toBe('the last command of the owner');
  });
  it.each([['a visitor', STRANGER], ['the owner', ACCOUNT]])('turns the crank no faster than a hand can: %s', (_, who) => {
    const seeded = visit(), w = world(who, who);
    // Each stroke finds the mill as it was, so it is never full.
    const crank = () => { w.saved.splice(0, 1, { ...seeded.saved[0]! }); try { w.send({ op: 'crank', id: 1, revision: 2 }); return true; } catch (error) { expect(String(error)).toContain('failed: too_fast'); return false; } };
    // Strokes that waited on the way are taken together, and then one every fifth of a second.
    expect(Array.from({ length: 9 }, crank)).toEqual([true, true, true, true, true, false, false, false, false]);
    let turned = 0;
    for (let ms = 0; ms < 4_000; ms += 20) { w.wait(20); if (crank()) turned++; }
    expect(turned).toBe(20);
    // Whoever clicks as fast as the game lets them is never refused, however long.
    w.wait(1_000);
    for (let i = 0; i < 50; i++) { expect(crank()).toBe(true); w.wait(200); }
  });
  it.each([undefined, 'guest'])('is refused everything else without rights: %s', (role) => {
    const w = visit(role), before = JSON.stringify([w.saved[0]!['stateJson'], w.bag()]);
    for (const command of [
      { op: 'withdraw', id: 2, kind: 'plank', count: 1 }, { op: 'withdraw', id: 1, kind: 'wood', count: 1 }, { op: 'remove', id: 1 }, { op: 'stop', id: 1 }, { op: 'start', id: 1 },
      { op: 'choose', id: 1, recipe: null }, { op: 'place', kind: 'hand_mill', tileX: 3, tileY: 0, direction: 'east' }, { op: 'boost', id: 1 },
      { op: 'belts', tileX: 3, tileY: 0, endX: 4, endY: 0, firstAxis: 'x' },
    ]) expect(() => w.send({ revision: 2, ...command }), command.op).toThrow(`Workshop ${command.op} failed: rights`);
    expect(() => w.send({ op: 'deposit', id: 2, kind: 'wood', count: 1 })).toThrow('failed: visitor_goods');
    expect(JSON.stringify([w.saved[0]!['stateJson'], w.bag()])).toBe(before);
  });
  it('takes goods out as a worker, and builds as a builder', () => {
    const worker = visit('worker');
    expect(() => worker.send({ op: 'withdraw', id: 2, kind: 'plank', count: 4 })).toThrow('refresh');
    worker.send({ revision: 2, op: 'withdraw', id: 2, kind: 'plank', count: 4 });
    expect(worker.bag().slots[1]).toEqual({ itemKind: 'plank', quantity: 12 });
    expect(worker.works().revision).toBe(3);
    expect(() => worker.send({ revision: 3, op: 'remove', id: 1 })).toThrow('rights');
    const builder = visit('builder');
    builder.send({ revision: 2, op: 'place', kind: 'hand_mill', tileX: 3, tileY: 0, direction: 'east' });
    // It counts for the character the owner plays, not for the one who built it.
    expect(builder.works().machines.map(({ kind, by }) => [kind, by])).toEqual([['hand_mill', BY], ['bin', BY], ['hand_mill', undefined]]);
    expect(() => builder.send({ revision: 3, op: 'boost', id: 1 })).toThrow('rights');
  });
});
