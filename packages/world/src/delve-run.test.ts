import { rollSheet } from './recipe-finds.js';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import * as sim from '@orchard/sim';
import { chance } from './chance.js';
import { delveOwnState, delveRoomWon, delveFall, delveState, forgetDelveRun, leaveDelve, startDelve, stepDelves, takeDelveFinds, throughDelveDoor, spawnDelveWave, workDelveFixture } from './delve-run.js';

vi.mock('spacetimedb/server', () => ({ SenderError: class extends Error {}, table: () => ({}), t: new Proxy({}, { get: () => () => new Proxy({}, { get: () => () => ({}) }) }) }));

type Row = Record<string, unknown>;
class Person { constructor(readonly name: string) {} toHexString(): string { return this.name; } isEqual(other: Person): boolean { return other.name === this.name; } }
const keyOf = (value: unknown): unknown => value instanceof Person ? value.name : value;
/** A table that keeps rows by one column and finds them by another. */
function rowsBy(key: string, index?: readonly [name: string, column: string]) {
  const rows = new Map<unknown, Row>(), put = (row: Row): Row => { rows.set(keyOf(row[key]), row); return row; };
  return { rows, iter: () => rows.values(), insert: (row: Row): Row => { if (rows.has(keyOf(row[key]))) throw new Error(`twice in the table: ${String(keyOf(row[key]))}`); return put(row); },
    [key]: { find: (value: unknown) => rows.get(keyOf(value)) ?? null, update: put, delete: (value: unknown) => rows.delete(keyOf(value)) },
    ...(index === undefined ? {} : { [index[0]]: { filter: (value: unknown) => [...rows.values()].filter(row => keyOf(row[index[1]]) === keyOf(value)) } }) };
}
const source = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
/** The functions of index.ts that bring people home and count their wins, as they stand there. */
function homeward(dependencies: Record<string, unknown>) {
  const names = ['playerStatisticRowId', 'syncDelveCompletionKeepsake', 'recordDelveCompletion', 'dropDelveBook', 'dropDelveWeapon', 'bringRogueMemberHome', 'finishRogueRun'];
  const text = names.map(name => source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name)!.getText(source)).join('\n');
  return new Function(...Object.keys(dependencies), ts.transpileModule(`${text}\nreturn {${names.join(',')}};`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText)(...Object.values(dependencies));
}
const TILE = sim.TILE_SIZE_FIXED, registry = sim.bootstrapContentRegistry();
function delve(names: readonly string[], chart = '', ground = '', draw = 1) {
  const people = names.map(name => new Person(name)), stash: [string, string, number][] = [], books: string[] = [], enemies: string[] = [], spawned: Row[] = [], removed: string[] = [];
  let tick = 1_000n;
  const db = {
    world_clock: { id: { find: () => ({ authorityTick: tick }) } }, rogue_run: rowsBy('id'), rogue_run_member: rowsBy('identity', ['by_run', 'runId']), rogue_run_upgrade: rowsBy('id', ['by_run', 'runId']), rogue_run_tally: rowsBy('runId'),
    chance_key: { id: { find: () => ({ a: draw, b: 2, c: 3, d: 4 }) } }, world_npc: rowsBy('id'), rogue_room_exit: rowsBy('id', ['by_run', 'runId']), delve_run_state: rowsBy('runId'), delve_member: rowsBy('identity', ['by_run', 'runId']), delve_find: rowsBy('id', ['by_identity', 'identity']), delve_record: rowsBy('identity'), delve_wins: rowsBy('identity'),
    player_position: rowsBy('identity'), player_stats: rowsBy('identity'), player_survival: rowsBy('identity'), player_public: rowsBy('identity'), player_quest_flag: rowsBy('id'), player_known_recipe: rowsBy('id', ['by_identity', 'identity']), player_statistic: rowsBy('id'), bow_charge: rowsBy('identity'),
  };
  for (const identity of people) {
    db.player_position.insert({ identity, spaceId: 7, x: 5 * TILE, y: 6 * TILE, facing: 'up' }); db.player_stats.insert({ identity, healthCenti: 9_000, manaCenti: 100, vigourCenti: 100, healthRemainder: 0, manaRemainder: 0, vigourRemainder: 0 });
    db.player_survival.insert({ identity, hungerCenti: 5_000 }); db.player_public.insert({ identity, online: true });
  }
  const ctxOf = (identity: Person) => ({ sender: identity, db }) as never;
  const home = homeward({ ...sim, chance, delveState, takeDelveFinds, forgetDelveRun, contentRegistry: () => registry, clearRogueRoomRows: () => undefined, pauseScenesFor: () => undefined, magicServices: {}, questServices: {}, takeDelveEssence: () => 0,
    spellRow: () => null, dropWorldItemStack: (_ctx: unknown, row: Row) => { books.push(JSON.stringify(row, (_key, value: unknown) => typeof value === 'bigint' ? String(value) : value)); },
    stashOverflow: (_ctx: unknown, identity: Person, stack: { itemKind: string; quantity: number }) => { stash.push([identity.name, stack.itemKind, stack.quantity]); },
    teleportPlayer: (_ctx: unknown, row: Row, spaceId: number, x: number, y: number) => services.teleportPlayer(_ctx, row, spaceId, x, y), recordPlayerStatistic: () => undefined });
  const services = {
    rogueNpcId: (_run: unknown, wave: number, slot: number) => BigInt(wave * 20 + slot), contentRegistry: () => registry, playerPartyId: () => 'friends', carriedCellsInSlotOrder: () => [{ itemKind: 'iron_pickaxe' }], removePlayerCarriedItem: (_ctx: unknown, itemKind: string) => { removed.push(itemKind); },
    rogueRunForIdentity: (_ctx: unknown, identity: Person) => { const member = db.rogue_run_member['identity' as never] as unknown as { find: (value: Person) => Row | null }; const row = member.find(identity); return row === null ? null : (db.rogue_run['id' as never] as unknown as { find: (value: unknown) => Row }).find(row['runId']); },
    beginDescent: (ctx: { readonly sender: Person }, joining: Row | null, roomKind: string) => {
      const run = joining ?? db.rogue_run.insert({ id: 1n, owner: ctx.sender, partyId: 'friends', spaceId: 50_000, seed: 77, roomNumber: 0, roomKind, theme: 'cave', phase: 'combat', wave: 0, maximumWaves: 0, currency: 0, createdTick: tick, updatedTick: tick });
      db.rogue_run_member.insert({ identity: ctx.sender, runId: run['id'], joinedTick: tick, returnSpaceId: 7, returnX: 5 * TILE, returnY: 6 * TILE, returnFacing: 'up', savedHealthCenti: 9_000, savedManaCenti: 100, savedVigourCenti: 100, savedHealthRemainder: 0, savedManaRemainder: 0, savedVigourRemainder: 0, savedHungerCenti: 5_000 });
      tick += 1n; return { run, position: db.player_position.rows.get(ctx.sender.name)!, tick, ground };
    },
    teleportPlayer: (_ctx: unknown, row: Row, spaceId: number, x: number, y: number) => { db.player_position.rows.set((row['identity'] as Person).name, { ...row, spaceId, x, y }); },
    clearRogueRoomRows: () => { db.rogue_room_exit.rows.clear(); }, placeRogueEnemies: (_ctx: unknown, _run: unknown, wave: readonly { readonly displayName: string }[], places: readonly Row[]) => { spawned.push(places[0]!); enemies.push(...wave.map(enemy => enemy.displayName)); },
    insertRogueOffers: () => undefined, insertRogueExits: (_ctx: unknown, run: Row) => { for (const exit of sim.generateDelveExits(run['seed'] as number, run['roomNumber'] as number, run['roomKind'] as never, run['theme'] as never)) db.rogue_room_exit.insert({ ...exit, id: `${String(run['id'])}:${String(run['roomNumber'])}:${exit.slot}`, runId: run['id'] }); },
    beginRogueReward: (_ctx: unknown, run: Row) => { const next = { ...run, phase: 'doors' }; db.rogue_run.rows.set(run['id'], next); services.insertRogueExits(null, next); },
    finishRogueRun: home.finishRogueRun, bringRogueMemberHome: home.bringRogueMemberHome, advancePlayerStats: (_ctx: unknown, identity: Person) => db.player_stats.rows.get(identity.name)!, resolvedStatsForRow: () => ({ maxHealthCenti: 10_000 }), noteFight: () => undefined, protectedInScene: () => false,
    recordFirstDelveWin: (ctx: unknown, identity: Person, at: bigint) => { const first = !db.player_quest_flag.rows.has(`${identity.name}:${sim.DELVE_COMPLETION_FLAG}`); home.recordDelveCompletion(ctx, identity, at); return first; },
  };
  for (const person of people) startDelve(ctxOf(person), services as never, person === people[0] ? chart : '');
  const run = (): Row => db.rogue_run.rows.get(1n)!;
  return { people, stash, books, enemies, spawned, removed, db, services: services as never, ctxOf, run, get tick() { return tick; }, pass: (ticks: number) => { tick += BigInt(ticks); },
    room: () => sim.delveRoomNow({ ...run(), marks: delveState(ctxOf(people[0]!), 1n)!.marks } as never)!, own: (person: Person) => delveOwnState(ctxOf(person))!,
    set: (patch: Row) => { db.rogue_run.rows.set(1n, { ...run(), ...patch }); }, stand: (person: Person, tileX: number, tileY: number) => { db.player_position.rows.set(person.name, { ...db.player_position.rows.get(person.name)!, x: (tileX + .5) * TILE, y: (tileY + .7) * TILE }); },
    win: () => delveRoomWon(ctxOf(people[0]!), services as never, run() as never, tick),
    door(person: Person, kind: string) { const exit = [...db.rogue_room_exit.rows.values()].find(row => row['destinationKind'] === kind)!; for (const other of people) if (db.rogue_run_member.rows.has(other.name)) this.stand(other, exit['tileX'] as number, exit['tileY'] as number); return throughDelveDoor(ctxOf(person), services as never, exit['slot'] as number); },
    at: (person: Person) => db.player_position.rows.get(person.name)!['spaceId'] };
}

describe('a run of several through the Delve', () => {
  it('keeps one charted floor plan while the party enters separately drawn rooms', () => {
    const f = delve(['ada', 'ben'], 'ice'), ada = f.people[0]!;
    const plan = sim.delveThemePlan(77, 'ice');
    const seen = new Set<number>();
    for (let floor = 0; floor < sim.DELVE_FLOORS; floor++) {
      const room = floor * sim.DELVE_FLOOR_ROOMS;
      expect(f.run()).toMatchObject({ roomNumber: room, theme: plan[floor] });
      expect(f.db.delve_run_state.rows.get(1n)).toMatchObject({ planSeed: 77 });
      const seed = f.run()['seed'] as number;
      expect(seed).not.toBe(77);
      seen.add(seed);
      const { playerSpawn } = f.room().layout;
      for (const person of f.people) {
        expect(f.own(person)).not.toHaveProperty('planSeed');
        expect(f.db.player_position.rows.get(person.name)).toMatchObject({
          x: (playerSpawn.tileX + .5) * TILE, y: (playerSpawn.tileY + .5) * TILE,
        });
      }
      if (floor + 1 === sim.DELVE_FLOORS) break;
      f.set({ roomNumber: room + sim.DELVE_FLOOR_ROOMS - 1, roomKind: 'boss', phase: 'combat' });
      f.win();
      f.door(ada, 'stair');
    }
    expect(seen.size).toBe(sim.DELVE_FLOORS);
  });

  it('continues a saved run with its original layout and floor sequence', () => {
    const f = delve(['ada']), ada = f.people[0]!;
    f.db.delve_run_state.rows.get(1n)!['planSeed'] = undefined;
    f.set({ seed: 77, roomNumber: 3, roomKind: 'boss', phase: 'combat' });
    f.win();
    f.door(ada, 'stair');
    const theme = sim.delveThemeFor(77, 4);
    expect(f.run()).toMatchObject({ seed: 77, roomNumber: 4, theme });
    expect(f.room().layout).toEqual(sim.generateDelveRoom(77, 4, 'combat', theme));
  });

  it('draws the wave separately while keeping the same room, spawn and group size', () => {
    const fight = (draw: number) => {
      const f = delve(['ada', 'ben'], '', '', draw);
      f.set({ seed: 77, roomKind: 'combat', roomNumber: 8, theme: 'cave', phase: 'combat' });
      spawnDelveWave(f.ctxOf(f.people[0]!), f.services, f.run() as never, 0, f.tick);
      expect(f.spawned[0]).toEqual(f.room().layout.enemySpawns[0]);
      return { enemies: f.enemies, spawned: f.spawned };
    };
    const first = fight(1), second = fight(2);
    expect(fight(1)).toEqual(first);
    expect(second.spawned).toEqual(first.spawned);
    expect(second.enemies).toHaveLength(first.enemies.length);
    expect(second.enemies).not.toEqual(first.enemies);
  });

  it('lets through a door from as far as the game offers it, and no farther', () => {
    for (const [away, opens] of [[2, true], [2.4, true], [2.5, true], [2.6, false]] as const) {
      const f = delve(['ada']), ada = f.people[0]!; f.set({ phase: 'doors' }); (f.services as unknown as { insertRogueExits: (ctx: unknown, run: Row) => void }).insertRogueExits(null, f.run());
      const exit = [...f.db.rogue_room_exit.rows.values()].find(row => row['destinationKind'] !== 'home')!;
      f.stand(ada, exit['tileX'] as number, (exit['tileY'] as number) + away - .2); // stand() puts the feet at .7 of a tile, a door is measured from its middle
      const go = (): boolean => throughDelveDoor(f.ctxOf(ada), f.services, exit['slot'] as number);
      if (opens) { expect(go(), `${away} tiles away`).toBe(true); expect(f.run()['roomNumber']).toBe(1); } else expect(go).toThrow('descent_door_out_of_range');
    }
    // The offer of the game is measured by the same number, for the words on the ground and for the sign over the door.
    const client = readFileSync(new URL('../../client/src/overworld-main.ts', import.meta.url), 'utf8');
    expect(client).toMatch(/dx \* dx \+ dy \* dy <= ROGUE_DOOR_REACH_FIXED \*\* 2\) candidates\.push\(\{\s*kind: 'rogue_door'/u);
    expect(client).toContain('near(exit.tileX, exit.tileY, ROGUE_DOOR_REACH_FIXED / TILE_SIZE_FIXED)');
  });

  it('brings friends to the one who waits at the fire, and takes one chart for all of them', () => {
    const f = delve(['ada', 'ben', 'cas'], 'ice');
    expect(f.db.rogue_run.rows.size).toBe(1); expect(f.db.delve_member.rows.size).toBe(3); expect(f.removed).toEqual(['delve_chart_ice']);
    expect(f.run()).toMatchObject({ roomKind: 'landing', theme: 'ice', phase: 'reward' }); expect(f.people.map(f.at)).toEqual([50_000, 50_000, 50_000]);
  });

  it('begins on the ground of the land its door stands in, and leaves the chart in the bag', () => {
    const f = delve(['ada'], 'ice', 'roots');
    expect(f.run()).toMatchObject({ theme: 'roots' }); expect(f.removed).toEqual([]);
  });

  it('brings the label of a secured drawing home from a guardian', () => {
    const f = delve(['ada']), ada = f.people[0]!, ctx = f.ctxOf(ada);
    f.set({ roomNumber: 7, roomKind: 'boss', theme: 'ice', phase: 'combat' });
    const roll = () => rollSheet(ctx, registry, ada as never, 'delve_ice', [f.run()['seed'] as number, 7, 'guardian', f.tick]);
    for (let n = 0; !roll() && n < 500; n++) f.pass(1);
    const sheet = roll()!;
    expect(sheet.label).toMatch(/^recipe:/u);
    f.win();
    expect(takeDelveFinds(ctx, ada as never)).toContainEqual({ itemKind: sheet.itemKind, label: sheet.label, quantity: 1 });
  });

  it('three go down: one falls, one goes home after the third guardian, one goes on', () => {
    const f = delve(['ada', 'ben', 'cas']), [ada, ben, cas] = f.people as [Person, Person, Person];
    // The guardian of the second floor: what was found so far is safe from here on.
    f.set({ roomNumber: 7, roomKind: 'boss', theme: 'ice', phase: 'combat' }); f.win();
    const safe = new Map(f.people.map(one => [one.name, f.own(one).finds]));
    for (const one of f.people) { expect(safe.get(one.name)!.length).toBeGreaterThan(0); expect(safe.get(one.name)!.every(find => find.secured > 0 && find.loose === 0)).toBe(true); }
    // More is found in the vault of the third floor, and there Ada falls.
    f.set({ roomNumber: 9, roomKind: 'vault', theme: 'ice', phase: 'doors' }); const chest = f.room().layout.fixtures.find(fixture => fixture.kind === 'chest')!; f.stand(ada, chest.tileX, chest.tileY + 1); f.stand(ben, 3, 3); f.stand(cas, 3, 3);
    workDelveFixture(f.ctxOf(ada), f.services, chest.id); expect(f.own(ada).finds.some(find => find.loose > 0)).toBe(true);
    expect(delveFall(f.ctxOf(ada), f.services, f.run() as never, ada as never, 'A dart')).toBe(true);
    expect(f.at(ada)).toBe(7); expect(f.stash).toEqual(safe.get('ada')!.map(find => ['ada', find.itemKind, find.secured]));
    expect(f.db.delve_record.rows.get('ada')).toMatchObject({ outcome: 'fell', felledBy: 'A dart', taught: false }); expect(f.books).toEqual([]); expect(f.db.player_stats.rows.get('ada')).toMatchObject({ healthCenti: 9_000 });
    expect([f.at(ben), f.at(cas)]).toEqual([50_000, 50_000]); expect(f.db.player_quest_flag.rows.has(`ada:${sim.DELVE_COMPLETION_FLAG}`)).toBe(false);
    // The third guardian: a win for the two who are there, at once.
    f.set({ roomNumber: 11, roomKind: 'boss', phase: 'combat' }); f.win();
    expect([ben, cas].map(one => f.db.player_quest_flag.rows.has(`${one.name}:${sim.DELVE_COMPLETION_FLAG}`))).toEqual([true, true]);
    f.stash.length = 0; const bens = f.own(ben).finds; expect(f.door(ben, 'home')).toBe(true);
    expect(f.at(ben)).toBe(7); expect(f.stash).toEqual(bens.map(find => ['ben', find.itemKind, find.secured + find.loose])); expect(f.db.delve_record.rows.get('ben')).toMatchObject({ outcome: 'won', taught: true }); expect(f.books).toHaveLength(1);
    // Cas goes on alone, falls on the fourth floor, and keeps the win, the book and everything up to the stair.
    expect(f.at(cas)).toBe(50_000); f.stash.length = 0; const cass = f.own(cas).finds; expect(f.door(cas, 'stair')).toBe(true); expect(f.run()).toMatchObject({ roomNumber: 12 });
    if (!delveFall(f.ctxOf(cas), f.services, f.run() as never, cas as never, 'An Ice Slime')) (f.services as { finishRogueRun: (ctx: never, run: Row, fall: Row) => void }).finishRogueRun(f.ctxOf(cas), f.run(), { by: 'An Ice Slime' });
    expect(f.at(cas)).toBe(7); expect(f.stash).toEqual(cass.map(find => ['cas', find.itemKind, find.secured + find.loose])); expect(f.db.delve_record.rows.get('cas')).toMatchObject({ outcome: 'fell', taught: true }); expect(f.books).toHaveLength(2);
    // Nothing of the run is left behind.
    expect([f.db.rogue_run, f.db.rogue_run_member, f.db.delve_run_state, f.db.delve_member, f.db.delve_find].map(table => table.rows.size)).toEqual([0, 0, 0, 0, 0]);
  });

  it('leaves somebody whose connection is gone untouched, and brings them home with what was safe when they stay away', () => {
    const f = delve(['ada', 'ben']), [ada, ben] = f.people as [Person, Person];
    f.set({ roomNumber: 3, roomKind: 'boss', theme: 'roots', phase: 'combat' }); f.win(); const safe = f.own(ben).finds;
    f.set({ roomNumber: 5, roomKind: 'trap', theme: 'dungeon', phase: 'doors' });
    const trap = f.room().layout.fixtures.find(fixture => fixture.kind === 'spikes')!; for (const one of [ada, ben]) f.stand(one, trap.tileX, trap.tileY);
    f.db.player_public.rows.set('ben', { identity: ben, online: false }); stepDelves(f.ctxOf(ada), f.services, f.tick);
    for (let step = 0; step < 100; step += 1) { f.pass(1); stepDelves(f.ctxOf(ada), f.services, f.tick); }
    expect(f.db.player_stats.rows.get('ada')!['healthCenti']).toBeLessThan(9_000); expect(f.db.player_stats.rows.get('ben')).toMatchObject({ healthCenti: 9_000 });
    // Back in time, nothing happened.
    f.db.player_public.rows.set('ben', { identity: ben, online: true }); f.pass(1); stepDelves(f.ctxOf(ada), f.services, f.tick); expect(f.own(ada).members.every(member => !member.away)).toBe(true);
    f.db.player_public.rows.set('ben', { identity: ben, online: false }); f.stand(ada, f.room().layout.playerSpawn.tileX, f.room().layout.playerSpawn.tileY); f.pass(1); stepDelves(f.ctxOf(ada), f.services, f.tick); f.pass(10 * 60 * sim.AUTHORITY_HZ); stepDelves(f.ctxOf(ada), f.services, f.tick);
    expect(f.at(ben)).toBe(7); expect(f.at(ada)).toBe(50_000); expect(f.stash).toEqual(safe.map(find => ['ben', find.itemKind, find.secured]));
  });

  it('lets nobody whose connection is gone hold up the others, and does not leave them in the water', () => {
    const f = delve(['ada', 'ben']), [ada, ben] = f.people as [Person, Person], size = sim.ROGUE_ROOM_SIZE_TILES;
    let seed = 1; while (sim.delvePuzzleFor(seed, 2) !== 'water') seed += 1; f.set({ seed, roomNumber: 2, roomKind: 'puzzle', theme: 'drowned', phase: 'doors' });
    const { layout, marks } = f.room(), valve = layout.fixtures.find(fixture => fixture.kind === 'valve')!, dry = sim.delveFullChannel(layout, marks) === 3 ? 4 : 3, bed = layout.liquid.findIndex(liquid => liquid === dry);
    const beside = [[0, 1], [0, -1], [1, 0], [-1, 0]].map(([x, y]) => [valve.tileX + x!, valve.tileY + y!] as const).find(([x, y]) => f.room().blocked[y * size + x] === 0)!;
    f.stand(ada, ...beside); f.stand(ben, bed % size, Math.floor(bed / size));
    expect(() => workDelveFixture(f.ctxOf(ada), f.services, valve.id)).toThrow('delve_somebody_there');
    f.db.player_public.rows.set('ben', { identity: ben, online: false }); f.pass(1); stepDelves(f.ctxOf(ada), f.services, f.tick);
    workDelveFixture(f.ctxOf(ada), f.services, valve.id); expect(f.room().blocked[bed]).toBe(1);
    const row = f.db.player_position.rows.get('ben')!; expect([row['x'], row['y']]).toEqual([(layout.playerSpawn.tileX + .5) * TILE, (layout.playerSpawn.tileY + .5) * TILE]);
  });

  it('gives a trap one blow and then mercy, so nobody is felled by standing in the same place for a moment', () => {
    const f = delve(['ada']), [ada] = f.people as [Person]; f.set({ roomNumber: 1, roomKind: 'trap', theme: 'dungeon', phase: 'doors' });
    const trap = f.room().layout.fixtures.find(fixture => fixture.kind === 'spikes')!; f.stand(ada, trap.tileX, trap.tileY); let blows = 0, health = 9_000;
    for (let step = 0; step < sim.DELVE_TRAP_BEATS.spikes.beat; step += 1) { f.pass(1); stepDelves(f.ctxOf(ada), f.services, f.tick); const now = f.db.player_stats.rows.get('ada')!['healthCenti'] as number; if (now < health) { blows += 1; expect(health - now).toBe(1_100); health = now; } }
    expect(blows).toBe(1);
  });

  it('wakes the hall with its guardian, warns first, and puts it to sleep when the guardian lies still', () => {
    const f = delve(['ada']), [ada] = f.people as [Person]; f.set({ roomNumber: 3, roomKind: 'boss', theme: 'dungeon', phase: 'combat' });
    const { layout } = f.room(), seals = layout.fixtures.filter(fixture => fixture.kind === 'seal'), trap = layout.fixtures.find(fixture => fixture.seal === seals[0]!.id)!, beat = sim.DELVE_TRAP_BEATS.spikes; f.stand(ada, trap.tileX, trap.tileY);
    const lose = (ticks: number): number => { const before = f.db.player_stats.rows.get('ada')!['healthCenti'] as number; for (let step = 0; step < ticks; step += 1) { f.pass(1); stepDelves(f.ctxOf(ada), f.services, f.tick); } return before - (f.db.player_stats.rows.get('ada')!['healthCenti'] as number); };
    const wave = (number: number): void => { f.set({ wave: number }); spawnDelveWave(f.ctxOf(ada), f.services, f.run() as never, number, f.tick); };
    wave(0); expect(lose(beat.beat)).toBe(0);
    f.db.world_npc.insert({ id: 0n, x: 9.5 * TILE, y: 8.5 * TILE });
    wave(1); expect(f.spawned.at(-1)).toEqual({ tileX: 9, tileY: 8 }); expect(f.enemies.filter(name => name === 'Crypt Guardian')).toHaveLength(2); expect(seals.map(({ id }) => f.room().marks[id]! > 0)).toEqual([true, false]); expect(lose(beat.warn)).toBe(0); expect(lose(beat.beat)).toBe(660);
    const first = f.room().marks[seals[0]!.id]; wave(2); expect(seals.map(({ id }) => f.room().marks[id]! > 0)).toEqual([true, true]); expect(f.room().marks[seals[0]!.id]).toBe(first);
    f.win(); expect(seals.map(({ id }) => f.room().marks[id])).toEqual([0, 0]); expect(lose(beat.beat)).toBe(0);
  });

  it('asks for a key or embers at the vault, and never opens it for nothing', () => {
    const f = delve(['ada']), [ada] = f.people as [Person]; let seed = 1; while (!sim.generateDelveExits(seed, 2 - 1, 'combat', 'cave').some(exit => exit.destinationKind === 'vault')) seed += 1;
    f.set({ seed, roomNumber: 1, roomKind: 'combat', theme: 'cave', phase: 'combat', currency: 3 }); f.win();
    expect(() => f.door(ada, 'vault')).toThrow('delve_vault_locked'); expect(f.run()).toMatchObject({ roomNumber: 1, currency: 3 });
    f.set({ currency: 40 }); f.door(ada, 'vault'); expect(f.run()).toMatchObject({ roomNumber: 2, roomKind: 'vault', currency: 40 - sim.delveVaultEmbers(registry, 2) });
  });

  it('forces a gate for Health, but never for the last of it', () => {
    const f = delve(['ada']), [ada] = f.people as [Person]; f.set({ roomNumber: 2, roomKind: 'puzzle', theme: 'cave', phase: 'doors' });
    let seed = 1; while (sim.delvePuzzleFor(seed, 2) === 'water') seed += 1; f.set({ seed });
    const gate = f.room().layout.fixtures.filter(fixture => fixture.kind === 'gate')[1]!; f.stand(ada, gate.tileX, gate.tileY + 1); f.db.player_stats.rows.set('ada', { ...f.db.player_stats.rows.get('ada')!, healthCenti: 700 });
    workDelveFixture(f.ctxOf(ada), f.services, gate.id); expect(f.db.player_stats.rows.get('ada')).toMatchObject({ healthCenti: 100 }); expect(f.room().blocked[gate.tileY * sim.ROGUE_ROOM_SIZE_TILES + gate.tileX]).toBe(0);
  });

  it('leaves by its own wish with what was safe, and the others go on', () => {
    const f = delve(['ada', 'ben']), [ada, ben] = f.people as [Person, Person]; leaveDelve(f.ctxOf(ada), f.services, f.run() as never, ada as never);
    expect(f.at(ada)).toBe(7); expect(f.at(ben)).toBe(50_000); expect(f.db.delve_record.rows.get('ada')).toMatchObject({ outcome: 'left' });
  });
});
