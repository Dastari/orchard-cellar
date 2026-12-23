import assert from 'node:assert/strict';
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tables } from '@orchard/world-bindings';
import { bootstrapMachineCatalogue, machineObstacles, readWorks, type Plan, type Stack } from '../packages/sim/src/automation/index.js';
import {
  boundsOverlap, collisionMapForCompiledMapDocument, compileMapDocument, HEARTH_ISLANDS, homesteadMarkerPlacementTiles, parseMapDocumentV3, playerHitboxBounds, terrainDocumentForMapV3,
  TILE_SIZE_FIXED, TOPSIDE_SPACE_ID, CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION,
} from '../packages/sim/src/index.js';
import { OwnerWorld, productionShapedDocumentJson, type AcceptanceOptions } from './chunk-runtime-browser-acceptance.js';
import { connectWorld, withTimeout, type WorldConnection } from './chunk-authority-live-rows.js';

/**
 * One workshop, its owner and a visitor (BUG-139), on the disposable world of scripts/workshop-visitors-run.sh:
 *   setup    publishes the island, gives the owner a homestead and builds a workshop with belts, steam and a railway
 *   rules    what a stranger, a worker and a builder may do; what blocks the way; who is never shut in
 *   train    a train past the machines, its rider and somebody who watches
 *   browser  the owner and the visitor in the real client, on a desktop and on a phone, with screenshots
 *   windows  the window of every kind of machine and of a freight car, opened with E, on three screens; the wheel at the
 *            bank of the plot; the buttons and menus of the workshop and the railway; Escape
 * VISITORS_PHASES picks some of them; `phone` is the browser without the desktop part.
 */
const [host, database, pageUrl, work, playwright, shots] = process.argv.slice(2) as [string, string, string, string, string, string];
const phases = (process.env['VISITORS_PHASES'] ?? 'setup,rules,train,browser,windows').split(',');
const stateFile = join(work, 'state.json');
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
async function until<T>(label: string, read: () => T | null | undefined | false, ms = 20_000): Promise<T> {
  for (const end = Date.now() + ms; ;) {
    const value = read();
    if (value) return value;
    if (Date.now() > end) throw new Error('timeout: ' + label);
    await sleep(40);
  }
}
const begun = Date.now(), pass = (text: string) => console.log(`PASS ${text} (${Math.round((Date.now() - begun) / 1000)} s)`);
const token = (who: string) => readFileSync(join(work, who + '-token'), 'utf8').trim();

const machines = bootstrapMachineCatalogue();
/** The crank in the window of the hand mill, on the desktop. */
const CRANK = [933, 609] as const;
/** Where the water of the plot begins, a place without any, and where somebody stands to build the wheel there. */
const BANK = { wheel: { tileX: 60, tileY: 58, direction: 'east' }, dry: { tileX: 63, tileY: 58, direction: 'east' }, by: { x: 60, y: 60 } } as const;
/** The buttons of the homestead in the row of the game, which is painted, on each of the three screens. */
const BUTTONS = {
  desktop: { workshop: [201, 678], railway: [255, 678] }, phone: { workshop: [100, 822], railway: [127, 822] }, 'phone-sideways': { workshop: [100, 368], railway: [127, 368] },
} as const;
class Client {
  #pulse: ReturnType<typeof setInterval>;
  #sequence = BigInt(Date.now());
  constructor(readonly name: string, readonly world: WorldConnection) {
    this.#pulse = setInterval(() => void this.reducers.heartbeat({ active: true }).catch(() => undefined), 5000);
  }
  static async join(name: string) {
    const world = await connectWorld({ host, database }, token(name), 60_000);
    await world.connection.reducers.acknowledgeInventoryProtocol({ version: CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION });
    await withTimeout('subscription_' + name, new Promise<void>((done, fail) => {
      world.connection.subscriptionBuilder().onApplied(() => done()).onError((context) => fail(new Error(String(context.event)))).subscribe([
        tables.playerPosition, tables.ownPlayerContainerCells, tables.spacePortal, tables.homestead, tables.worldClock,
        tables.ownWorkshop, tables.visitedWorkshop, tables.visitedMachine, tables.activeRailway, tables.ownEnterprise, tables.ownAdminMutationPreviews,
      ]);
    }), 60_000);
    return new Client(name, world);
  }
  get db() { return this.world.connection.db; }
  get reducers() { return this.world.connection.reducers; }
  get identity() { return this.world.identity; }
  get position() { return this.db.playerPosition.identity.find(this.identity)!; }
  get tile() { return { x: this.position.x / TILE_SIZE_FIXED, y: this.position.y / TILE_SIZE_FIXED, spaceId: this.position.spaceId }; }
  get works() {
    const row = [...this.db.ownWorkshop.iter()][0];
    return row === undefined ? null : readWorks(row.stateJson, machines, 0);
  }
  get visit() { return [...this.db.visitedWorkshop.iter()][0]; }
  holds(kind: string) { return [...this.db.ownPlayerContainerCells.iter()].filter((c) => c.itemKind === kind).reduce((n, c) => n + c.quantity, 0); }
  /** The answer of the world: null when it was done, otherwise why not. */
  async act(command: Record<string, unknown>): Promise<string | null> {
    const revision = this.works?.revision ?? this.visit?.revision ?? 0;
    const error = await this.reducers.workshopAction({ commandJson: JSON.stringify({ revision, ...command }) }).then(() => null, (e: unknown) => e instanceof Error ? e.message : String(e));
    await sleep(60);
    return error;
  }
  async rail(command: Record<string, unknown>) {
    const { spaceId, revision } = [...this.db.activeRailway.iter()][0]!;
    await this.reducers.railwayAction({ commandJson: JSON.stringify({ spaceId, revision, id: 'v' + String(Date.now()) + String(Math.random()).slice(2, 8), ...command }) })
      .catch((error: unknown) => { throw new Error(`${String(error)} for ${JSON.stringify(command)} at ${JSON.stringify(this.tile)}`); });
    await sleep(60);
  }
  /** Whether the feet touch what a machine blocks. */
  touches(machine: Plan) {
    const feet = playerHitboxBounds(this.position);
    return machineObstacles([machine], machines).some((box) => boundsOverlap(box, feet));
  }
  /** Walks on until nothing moves any more, or as far as `tiles`. */
  async walk(direction: 'up' | 'down', tiles: number) {
    const from = this.tile, input = (way: string) => {
      this.#sequence += 1n;
      return this.reducers.setInput({ direction: way, sequence: this.#sequence, clientTick: this.#sequence, sprinting: false });
    };
    for (let last = from.y, still = 0; still < 8 && Math.abs(this.tile.y - from.y) < tiles; last = this.tile.y) {
      await input(direction);
      await sleep(120);
      still = this.tile.y === last ? still + 1 : 0;
    }
    await input('idle');
    await sleep(200);
    return { from, to: this.tile };
  }
  leave() { clearInterval(this.#pulse); this.world.connection.disconnect(); }
}

let mutation = 0;
async function admin(by: Client, run: (common: { clientMutationId: string; reason: string; dryRun: boolean; previewFingerprint: string | undefined }, base: string | null) => Promise<unknown>) {
  for (let attempt = 0; ; attempt++) {
    const clientMutationId = `visitors-${Date.now()}-${++mutation}`, common = { clientMutationId, reason: 'Disposable workshop fixture' };
    try {
      await run({ ...common, dryRun: true, previewFingerprint: undefined }, null);
      const preview = await until('admin preview', () => [...by.db.ownAdminMutationPreviews.iter()].find((p) => p.clientMutationId === clientMutationId));
      await run({ ...common, dryRun: false, previewFingerprint: preview.fingerprint }, preview.baseVersion);
      return;
    } catch (error) {
      if (attempt > 30 || !/revision_conflict|preview_stale/.test(String(error))) throw error;
    }
  }
}
async function teleport(by: Client, who: Client, spaceId: number, tileX: number, tileY: number) {
  await admin(by, (common, base) => by.reducers.adminTeleportPlayer({ ...common, identity: who.identity, spaceId, tileX, tileY, expectedBaseVersion: base ?? '' }));
  await until('the arrival', () => {
    const at = by.db.playerPosition.identity.find(who.identity);
    return at?.spaceId === spaceId && Math.floor(at.x / TILE_SIZE_FIXED) === tileX && Math.floor(at.y / TILE_SIZE_FIXED) === tileY;
  });
  await sleep(200);
}
/** Fills somebody's bag up to these numbers. */
async function give(by: Client, who: Client, goods: Record<string, number>) {
  const stacks = Object.entries(goods).map(([itemKind, wanted]) => ({ itemKind, quantity: wanted - who.holds(itemKind), durability: undefined })).filter(({ quantity }) => quantity > 0);
  if (!stacks.length) return;
  await admin(by, async (common, base) => by.reducers.adminGiveItems({
    ...common, identity: who.identity, stacks,
    expectedBaseVersion: base ?? (JSON.parse(await by.world.connection.procedures.adminPlayerInventory({ identity: who.world.identityHex })) as { version: string }).version,
  }));
  await until('the goods', () => Object.entries(goods).every(([kind, wanted]) => who.holds(kind) >= wanted));
}
async function sql(query: string) {
  const answer = await fetch(`${host}/v1/database/${database}/sql`, { method: 'POST', headers: { Authorization: 'Bearer ' + token('admin') }, body: query });
  if (!answer.ok) throw new Error('sql: ' + await answer.text());
}

async function setup(boss: Client, owner: Client) {
  const options = { host, database, tokenFile: join(work, 'admin-token'), onUrl: pageUrl, legacyUrl: pageUrl, chunkDir: join(work, 'chunks'), evidenceDir: join(work, 'evidence') } as AcceptanceOptions;
  const island = productionShapedDocumentJson(), world = await OwnerWorld.open(options);
  if (world.mapRow() === null) {
    await world.publishMap(island);
    const [made] = readdirSync(options.evidenceDir).filter((name) => existsSync(join(options.evidenceDir, name, 'chunks')));
    cpSync(join(options.evidenceDir, made!, 'chunks'), join(options.chunkDir, String(TOPSIDE_SPACE_ID)), { recursive: true });
  }
  await world.setChunkAuthority('on');
  world.close();
  pass('published the island');
  const ground = collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(parseMapDocumentV3(island))));
  const free = (x: number, y: number) => !ground.blocked[y * ground.width + x];
  const { minX, maxX, minY, maxY } = HEARTH_ISLANDS.willowharbour;
  const settled = () => [...owner.db.homestead.iter()].find((h) => h.owner.isEqual(owner.identity));
  let home: { spaceId: number } | undefined = settled();
  if (!home) {
    await give(boss, owner, { homestead_deed: 1 });
    const slot = await until('deed', () => [...owner.db.ownPlayerContainerCells.iter()].find((c) => c.itemKind === 'homestead_deed' && c.container === 'hotbar'));
    await owner.reducers.selectHotbar({ slot: slot.index });
  }
  search: for (let y = minY + 4; !home && y < maxY - 4; y += 3) for (let x = minX + 4; x < maxX - 4; x += 3) {
    if (![...homesteadMarkerPlacementTiles(x, y), { tileX: x, tileY: y + 2 }].every((t) => free(t.tileX, t.tileY))) continue;
    try {
      await teleport(boss, owner, TOPSIDE_SPACE_ID, x, y + 2);
      await owner.reducers.useSelected({ verb: 'place', targetKind: '', entityId: 0n, tileX: x, tileY: y, actionId: '', quantity: 0, phase: '', aimX: 0, aimY: 0, chargeMs: 0, equipmentIndex: 0 });
    } catch (error) {
      if (/blocked|out_of_range|position|occupied/i.test(String(error))) continue;
      throw error;
    }
    home = await until('homestead', settled);
    break search;
  }
  assert(home, 'no site for the homestead');
  const { spaceId } = home;
  await enter(boss, owner, spaceId);
  await give(boss, owner, { wood: 200, plank: 60, iron_bar: 60, apple: 60, coal: 20, sawmill: 1 });
  const at = (x: number, y: number) => teleport(boss, owner, spaceId, x, y);
  const place = async (kind: string, tileX: number, tileY: number, direction = 'east') => {
    assert.equal(await owner.act({ op: 'place', kind, tileX, tileY, direction }), null, `${kind} at ${tileX},${tileY}`);
    return until(kind, () => owner.works?.machines.find((m) => m.tileX === tileX && m.tileY === tileY)?.id);
  };
  const load = async (id: number, kind: string, count: number) => assert.equal(await owner.act({ op: 'deposit', id, kind, count }), null, `${count} ${kind} into ${id}`);
  await at(61, 77);
  for (const { id } of owner.works?.machines ?? []) await owner.act({ op: 'remove', id });
  const mill = await place('hand_mill', 60, 76);
  await load(mill, 'wood', 8);
  for (let i = 0; i < 40 && !owner.works!.machines[0]!.output.length; i++) { await owner.act({ op: 'crank', id: mill }); await sleep(150); }
  assert(owner.works!.machines[0]!.output.length, 'the hand mill made nothing');
  // The railway, with a station that gives the boiler its water.
  const laid = [...owner.db.activeRailway.iter()][0]!.snapshotJson;
  for (let x = 54; x <= 62; x++) {
    if ((x - 54) % 4 === 0) await at(Math.min(x + 1, 61), 76);
    if (!laid.includes(`"tileX":${x},"tileY":74`)) await owner.rail({ op: 'place', tileX: x, tileY: 74, fixture: x === 56 ? 'station' : 'track' });
  }
  await at(58, 76);
  await owner.rail({ op: 'spawn', tileX: 60, tileY: 74, facing: 'west', kind: 'minecart' });
  const boiler = await place('boiler', 56, 73);
  await place('steam_engine', 57, 73);
  await place('shaft', 58, 73);
  await load(boiler, 'coal', 10);
  await at(60, 71);
  const press = await place('press', 59, 73);
  await place('belt_straight', 60, 73);
  await place('belt_straight', 61, 73);
  await place('bin', 62, 73);
  const hopper = await place('hopper', 57, 70);
  assert.equal(await owner.act({ op: 'belts', tileX: 58, tileY: 70, endX: 62, endY: 70, firstAxis: 'x' }), null, 'belts');
  await place('bin', 63, 70);
  await load(press, 'apple', 8);
  await load(hopper, 'apple', 30);
  await at(68, 74);
  await place('sawmill', 67, 72);
  const state = { spaceId, mill, boiler, press, hopper };
  writeFileSync(stateFile, JSON.stringify(state));
  pass(`built a workshop of ${owner.works!.machines.length} pieces in space ${spaceId}`);
}
async function enter(boss: Client, who: Client, spaceId: number) {
  if (who.position.spaceId === spaceId) return;
  const portal = await until('portal', () => who.db.spacePortal.id.find(spaceId * 2));
  await teleport(boss, who, TOPSIDE_SPACE_ID, portal.fromTileX, portal.fromTileY);
  await who.reducers.usePortal({ portalId: portal.id });
  await until(who.name + ' inside', () => who.position.spaceId === spaceId);
}

type State = { spaceId: number; mill: number; boiler: number; press: number; hopper: number };
async function rules(boss: Client, owner: Client, visitor: Client, s: State) {
  const go = (who: Client, x: number, y: number) => teleport(boss, who, s.spaceId, x, y);
  await enter(boss, owner, s.spaceId);
  if (!owner.db.homestead.spaceId.find(s.spaceId)!.gateOpen) {
    await assert.rejects(enter(boss, visitor, s.spaceId), /homestead_private/);
    await go(owner, 64, 77);
    await owner.reducers.toggleHomesteadGate({});
  }
  await enter(boss, visitor, s.spaceId);
  await give(boss, visitor, { apple: 20, wood: 20, coal: 5, plank: 20, iron_bar: 10 });
  await until('the visited workshop', () => visitor.visit);
  if (visitor.visit?.role !== 'visitor') await owner.reducers.removeHomesteadMember({ identity: visitor.identity, kick: false });
  const visit = await until('a stranger', () => visitor.visit?.role === 'visitor' && visitor.visit);
  assert.equal(visitor.db.ownWorkshop.count(), 0n);
  assert.equal(visitor.db.ownEnterprise.count(), 0n);
  assert.equal(visit.role, 'visitor');
  const sent = () => visit.layoutJson + [...visitor.db.visitedMachine.iter()].map((m) => m.stateJson).join('') + [...visitor.db.activeRailway.iter()].map((r) => r.snapshotJson).join('');
  assert.equal((JSON.parse(visit.layoutJson) as { m: unknown[] }).m.length, owner.works!.machines.length);
  assert(!sent().includes(owner.world.identityHex), 'the owner is named in what a visitor is sent');
  assert(visitor.db.visitedMachine.count() > 0n && visitor.db.activeRailway.count() === 1n);
  pass(`a stranger is sent ${sent().length} characters for ${owner.works!.machines.length} pieces, and nobody's name`);

  await go(visitor, 58, 75);
  const machine = (id: number) => owner.works!.machines.find((m) => m.id === id)!, count = (list: readonly Stack[], kind: string) => list.find((x) => x.kind === kind)?.count ?? 0;
  const apples = count(machine(s.press).input, 'apple');
  assert.equal(await visitor.act({ op: 'deposit', id: s.press, kind: 'apple', count: 2 }), null);
  await until('the apples in the press', () => count(machine(s.press).input, 'apple') >= apples + 1);
  assert.equal(await visitor.act({ op: 'deposit', id: s.boiler, kind: 'coal', count: 1 }), null);
  assert.equal(await visitor.act({ op: 'crank', id: s.mill }), null);
  assert.equal(visitor.holds('apple'), 18);
  pass('a stranger loads the press and the boiler from their own bag and turns the crank');
  const before = JSON.stringify(owner.works!.machines.map(({ id, kind }) => [id, kind])), bag = visitor.holds('plank');
  const forbidden = [
    { op: 'withdraw', id: s.press, kind: 'apple', count: 1 }, { op: 'withdraw', id: s.boiler, kind: 'coal', count: 1 }, { op: 'withdraw', id: s.mill, kind: 'plank', count: 1 },
    { op: 'remove', id: s.press }, { op: 'stop', id: s.press }, { op: 'choose', id: s.mill, recipe: null }, { op: 'boost', id: s.press },
    { op: 'place', kind: 'bin', tileX: 61, tileY: 76, direction: 'east' }, { op: 'belts', tileX: 60, tileY: 77, endX: 61, endY: 77, firstAxis: 'x' },
  ];
  for (const command of forbidden) assert.match(await visitor.act(command) ?? 'done', /failed: rights/, JSON.stringify(command));
  assert.equal(JSON.stringify(owner.works!.machines.map(({ id, kind }) => [id, kind])), before);
  assert.equal(visitor.holds('plank'), bag);
  await assert.rejects(visitor.rail({ op: 'place', tileX: 61, tileY: 75, fixture: 'track' }), /rail_access/);
  pass('a stranger is refused ' + [...new Set(forbidden.map(({ op }) => op))].join(', ') + ' and the railway');

  const role = async (name: string) => {
    await owner.reducers.setHomesteadMemberRole({ identity: visitor.identity, role: name });
    await until('role ' + name, () => visitor.visit?.role === name);
  };
  await role('guest');
  assert.match(await visitor.act({ op: 'withdraw', id: s.press, kind: 'apple', count: 1 }) ?? 'done', /rights/);
  await role('worker');
  assert.equal(await visitor.act({ op: 'withdraw', id: s.press, kind: 'apple', count: 1 }), null);
  assert.equal(await visitor.act({ op: 'stop', id: s.press }), null);
  assert.equal(await visitor.act({ op: 'start', id: s.press }), null);
  assert.match(await visitor.act({ op: 'remove', id: s.press }) ?? 'done', /rights/);
  await role('builder');
  assert.equal(await visitor.act({ op: 'place', kind: 'bin', tileX: 61, tileY: 76, direction: 'east' }), null);
  const bin = await until('the bin', () => owner.works!.machines.find((m) => m.tileX === 61 && m.tileY === 76));
  assert.equal(await visitor.act({ op: 'remove', id: bin.id }), null);
  await owner.reducers.removeHomesteadMember({ identity: visitor.identity, kick: false });
  await until('no role', () => visitor.visit?.role === 'visitor');
  pass('a guest may no more than a stranger, a worker takes out and stops, a builder builds and removes');

  // The press stands at 59,73 and the shaft west of it is free.
  await go(visitor, 59, 71);
  const down = await visitor.walk('down', 4);
  assert(down.to.y > 73 && down.to.y < 73.7 && !visitor.touches(machine(s.press)), 'walked into the press: ' + JSON.stringify(down));
  await go(visitor, 58, 71);
  const over = await visitor.walk('down', 3);
  assert(over.to.y > 74.4, 'stopped by a shaft: ' + JSON.stringify(over));
  pass(`the press blocks (at ${down.to.y.toFixed(2)}), the shaft and the rails do not (as far as ${over.to.y.toFixed(2)})`);

  await go(owner, 70, 65);
  for (const { id, kind, tileX, tileY } of owner.works!.machines) if (kind === 'bin' && tileX > 70 && tileY < 68) await owner.act({ op: 'remove', id });
  await go(visitor, 72, 65);
  // The feet of somebody in the middle of a tile are on its upper edge.
  assert.match(await owner.act({ op: 'place', kind: 'bin', tileX: 72, tileY: 64, direction: 'east' }) ?? 'done', /somebody_there/);
  const ring = [[71, 63], [72, 63], [73, 63], [71, 64], [73, 64], [71, 65], [73, 65], [71, 66], [73, 66], [72, 66]] as const;
  const answers: (string | null)[] = [];
  for (const [tileX, tileY] of ring) answers.push(await owner.act({ op: 'place', kind: 'bin', tileX, tileY, direction: 'east' }));
  assert.deepEqual(answers.slice(0, -1), Array(ring.length - 1).fill(null));
  assert.match(answers.at(-1) ?? 'done', /closes_way_out/);
  const out = await visitor.walk('down', 3);
  assert(out.to.y > 67, 'could not leave by the last gap: ' + JSON.stringify(out));
  pass('nothing is built onto somebody, and the last way out stays open');

  // Somebody who stands in a machine, as after the update that made it solid, walks out of it.
  const [press, stuck] = [machine(s.press), visitor.position];
  await sql(`UPDATE player_position SET x = ${Math.round((press.tileX + 0.5) * TILE_SIZE_FIXED)}, y = ${Math.round((press.tileY + 0.9) * TILE_SIZE_FIXED)} WHERE identity = 0x${visitor.world.identityHex}`);
  await until('in the press', () => visitor.position.x !== stuck.x && visitor.touches(press));
  const freed = await visitor.walk('up', 2);
  assert(freed.to.y < freed.from.y - 1.5, 'stuck in the press: ' + JSON.stringify(freed));
  const back = await visitor.walk('down', 3);
  assert(back.to.y > back.from.y && !visitor.touches(press), 'walked back in: ' + JSON.stringify(back));
  pass('somebody inside a machine walks out, and not in again');

}
/** A train runs along machines and over track that a machine stands beside, and its rider steps off on free ground. */
async function train(boss: Client, owner: Client, visitor: Client, s: State) {
  await enter(boss, owner, s.spaceId);
  await enter(boss, visitor, s.spaceId);
  await teleport(boss, visitor, s.spaceId, 63, 77);
  await teleport(boss, owner, s.spaceId, 61, 74);
  const railway = (who: Client) => JSON.parse([...who.db.activeRailway.iter()][0]!.snapshotJson) as { cars: { x: number }[]; trains: { id: string; status: string }[] };
  const [first] = railway(owner).trains, from = railway(visitor).cars[0]!.x;
  await assert.rejects(visitor.rail({ op: 'board', train: first!.id, car: 0 }), /rail_access/);
  await owner.rail({ op: 'board', train: first!.id, car: 0 });
  await owner.rail({ op: 'go', train: first!.id }).catch(() => owner.rail({ op: 'reverse', train: first!.id }));
  await until('the train on its way', () => Math.abs(railway(visitor).cars[0]!.x - from) > 1);
  await until('the end of the line', () => [54.5, 62.5].includes(railway(visitor).cars[0]!.x), 40_000);
  await owner.rail({ op: 'brake', train: first!.id }).catch(() => undefined);
  // It still has its speed in the beat it arrives; nobody steps off before it stands.
  await until('the train to stand', () => !['running', 'braking'].includes(railway(owner).trains[0]!.status));
  await owner.rail({ op: 'disembark' }).catch((error: unknown) => { throw new Error(`${String(error)} from ${JSON.stringify(railway(owner))}`); });
  assert(owner.works!.machines.every((m) => !owner.touches(m)), 'stepped off into a machine');
  pass('a train runs past the machines with the visitor watching, and its rider steps off beside them');
}

/** A second corner with one of everything that has a window: steam and a crusher, a wheel, a shaft, a mill and freight. */
async function corner(boss: Client, owner: Client, s: State) {
  await enter(boss, owner, s.spaceId);
  await give(boss, owner, { wood: 120, plank: 90, iron_bar: 90, coal: 40, stone: 40, crusher: 1 });
  const at = (x: number, y: number) => teleport(boss, owner, s.spaceId, x, y), standing = () => owner.works!.machines;
  const place = async (kind: string, tileX: number, tileY: number, direction = 'east', goods?: [string, number]) => {
    let machine = standing().find((m) => m.tileX === tileX && m.tileY === tileY);
    if (!machine) {
      assert.equal(await owner.act({ op: 'place', kind, tileX, tileY, direction }), null, `${kind} at ${tileX},${tileY}`);
      machine = await until(kind, () => standing().find((m) => m.tileX === tileX && m.tileY === tileY));
      if (goods) assert.equal(await owner.act({ op: 'deposit', id: machine.id, kind: goods[0], count: goods[1] }), null, kind + ' takes ' + goods[0]);
    }
    return machine.id;
  };
  const rails = [...owner.db.activeRailway.iter()][0]!.snapshotJson;
  await at(52, 64);
  if (!rails.includes('"tileX":50,"tileY":62')) for (let x = 50; x <= 57; x++) {
    if (x === 54) await at(55, 64);
    await owner.rail({ op: 'place', tileX: x, tileY: 62, fixture: x === 56 ? 'station' : 'track' });
  }
  const railway = () => JSON.parse([...owner.db.activeRailway.iter()][0]!.snapshotJson) as { cars: { visual: string; train: string }[]; trains: { id: string; cargo?: unknown[][] }[] };
  const cars = () => railway().cars;
  const freight = () => cars().find((c) => c.visual === 'freight_car');
  if (!freight()) {
    await at(53, 64);
    await owner.rail({ op: 'spawn', tileX: 54, tileY: 62, facing: 'east', kind: 'locomotive' });
    const engine = await until('the engine', () => cars().find((c) => c.visual === 'locomotive'));
    await owner.rail({ op: 'couple', tileX: 53, tileY: 62, kind: 'freight_car', train: engine.train });
  }
  const { train } = await until('the freight car', freight);
  if (!railway().trains.find(({ id }) => id === train)!.cargo?.[1]?.length) {
    await at(52, 62);
    for (const [item, count] of [['plank', 48], ['iron_bar', 12], ['coal', 6]] as const) await owner.rail({ op: 'load', train, car: 1, item, count });
  }
  await at(54, 64);
  await place('loader', 53, 63, 'north', ['wood', 20]);
  await at(55, 60);
  await place('bin', 53, 61, 'east', ['stone', 6]);
  const boiler = await place('boiler', 56, 61, 'east', ['coal', 12]);
  await place('steam_engine', 57, 61);
  await at(60, 62);
  const crusher = await place('crusher', 58, 62, 'east', ['stone', 20]);
  // The wheel stands on the bank of the plot, in the shallows people wade through, and nowhere else.
  const { wheel, dry, by } = BANK;
  await at(by.x, by.y);
  if (!standing().some((m) => m.kind === 'waterwheel')) {
    assert.match(String(await owner.act({ op: 'place', kind: 'waterwheel', ...dry })), /dry/, 'a wheel on dry land');
    await place('waterwheel', wheel.tileX, wheel.tileY, wheel.direction);
    await place('shaft', wheel.tileX + 1, wheel.tileY);
    await place('mill', wheel.tileX + 2, wheel.tileY, 'east', ['wood', 30]);
    await until('the wheel', () => standing().some((m) => m.kind === 'waterwheel' && m.state === 'working'));
  }
  pass(`built a corner with everything that has a window (${standing().length} pieces)`);
  return { boiler, crusher };
}

/* eslint-disable @typescript-eslint/no-explicit-any -- playwright-core is loaded from outside the workspace */
async function browser(boss: Client, s: State) {
  const { chromium } = createRequire(import.meta.url)(playwright) as any;
  const chrome = await chromium.launch({ executablePath: process.env['S4G_CHROME'] ?? '/usr/bin/google-chrome', headless: true });
  const errors: string[] = [];
  const open = async (who: string, phone: boolean, sideways = false) => {
    const context = await chrome.newContext(phone ? { viewport: sideways ? { width: 844, height: 390 } : { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 720 } });
    await context.addInitScript(`globalThis.__s4gChunkAuthority = 'on'; globalThis.__s4gGateFix = true; sessionStorage.setItem('orchard:camp:in-world', '1');
      localStorage.setItem(${JSON.stringify(`orchard:world:${pageUrl}:${database}:${who}:token`)}, ${JSON.stringify(token(who))});`);
    const page = await context.newPage();
    page.on('pageerror', (error: Error) => errors.push(who + ': ' + error.message));
    await page.goto(`${pageUrl}/?slot=${who}`, { waitUntil: 'domcontentloaded' });
    const inWorld = () => page.waitForFunction('window.__orchardOverworld?.predictedPosition?.() != null', null, { timeout: 40_000 });
    // The game gives up on a picture after a quarter of a minute, which a busy computer can take. It gets one more try.
    await inWorld().catch(() => { errors.length = 0; return page.reload({ waitUntil: 'domcontentloaded' }).then(inWorld); }).catch(async (error: Error) => { await page.screenshot({ path: join(shots, 'stuck.png') }); console.log(errors, page.url(), await page.evaluate('JSON.stringify(window.__orchardOverworld?.connectionStatus?.() ?? document.body.innerText.slice(0, 500))')); throw error; });
    return page;
  };
  const shot = async (page: any, name: string) => { await page.screenshot({ path: join(shots, name + '.png') }); console.log(join(shots, name + '.png')); };
  const noon = (page: any) => page.evaluate(`window.__orchardOverworld.setLightingPreview({ clockHours: 12, continuousDay: 12, lunarProgress: 0.25, lunarIllumination: 0, cloudCover: 0 })`);
  /** Where somebody is for their own client, and for the world. */
  const stands = (page: any) => page.evaluate(`(() => { const o = window.__orchardOverworld, s = o.snapshot(), p = o.predictedPosition(), me = [...s.players.values()].find((x) => x.identity.toHexString() === s.identityHex);
    return { x: p.x / ${TILE_SIZE_FIXED}, y: p.y / ${TILE_SIZE_FIXED}, worldX: me.x / ${TILE_SIZE_FIXED}, worldY: me.y / ${TILE_SIZE_FIXED} }; })()`) as Promise<{ x: number; y: number; worldX: number; worldY: number }>;
  /** The middle of a tile on the page. */
  const tile = async (page: any, x: number, y: number) => {
    const me = await stands(page), { width, height } = page.viewportSize();
    return { x: width / 2 + (x + 0.5 - me.x) * 32, y: height / 2 + (y + 0.5 - me.y) * 32 };
  };
  const touch = async (page: any, x: number, y: number, phone: boolean) => {
    const at = await tile(page, x, y);
    await (phone ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y));
    await sleep(1500);
  };

  /** Every window, opened with the key the game shows for it. */
  const windows = async () => {
    const builder = await Client.join('owner');
    await corner(boss, builder, s);
    const stand = (x: number, y: number) => teleport(boss, builder, s.spaceId, x, y);
    const title = (page: any) => page.evaluate(`(() => { const o = document.querySelector('.machine-overlay'); return o.hidden ? null : o.getAttribute('aria-label'); })()`) as Promise<string | null>;
    const settled = async (page: any, x: number, y: number) => { for (let i = 0; i < 60; i++) { const me = await stands(page); if (Math.hypot(me.x - x, me.y - y) < 1.2) break; await sleep(100); } await sleep(500); };
    const displayName = (kind: string) => machines.machines.get(kind)?.definition.displayName ?? 'Freight Car';
    const spots = [
      ['crusher', 'crusher', 60, 62], ['water-wheel', 'waterwheel', 60, 57], ['hand-mill', 'hand_mill', 61, 76], ['belt', 'belt_straight', 60, 69],
      ['bin', 'bin', 64, 70], ['boiler', 'boiler', 56, 60], ['freight', 'freight_car', 52, 62],
    ] as const;
    const only = process.env['VISITORS_SCREENS']?.split(',');
    for (const [screen, phone, sideways] of [['desktop', false, false], ['phone', true, false], ['phone-sideways', true, true]] as const) {
      if (only && !only.includes(screen)) continue;
      const page = await open('owner', phone, sideways);
      await sleep(2500);
      await noon(page);
      for (const [name, kind, x, y] of spots) {
        const label = displayName(kind);
        await stand(x, y);
        await settled(page, x + 0.5, y + 0.5);
        if (name === 'hand-mill' || name === 'freight') await shot(page, `${screen}-prompt-${name}`);
        await page.keyboard.press('KeyE');
        await sleep(900);
        assert.equal(await title(page), label, `E at ${x},${y} on ${screen}`);
        await shot(page, `${screen}-${name}`);
        await page.keyboard.press('Escape');
        await sleep(200);
        assert.equal(await title(page), null, 'Escape closes ' + label);
      }
      await stand(BANK.by.x, BANK.by.y);
      await settled(page, BANK.by.x + 0.5, BANK.by.y + 0.5);
      await shot(page, `${screen}-bank`);
      const menu = () => page.evaluate(`document.querySelector('.industry-dock').hidden`).then((hidden: boolean) => !hidden) as Promise<boolean>;
      const press = async (button: 'workshop' | 'railway') => {
        const [x, y] = BUTTONS[screen][button];
        if (!phone) {
          await page.mouse.move(x, y);
          await sleep(900);
          await shot(page, `${screen}-tooltip-${button}`);
        }
        await (phone ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
        await sleep(900);
        assert.equal(await menu(), true, `the ${button} button on ${screen}`);
      };
      await press('railway');
      await shot(page, `${screen}-railway-menu`);
      // On a desktop one menu takes the place of the other; on a phone the open menu lies over the buttons.
      if (phone) {
        await page.keyboard.press('Escape');
        await sleep(300);
        assert.equal(await menu(), false);
      }
      // A shaft lies among machines, so it is opened from the build menu.
      await press('workshop');
      await shot(page, `${screen}-workshop-menu`);
      await touch(page, BANK.wheel.tileX + 1, BANK.wheel.tileY, phone);
      assert.equal(await title(page), displayName('shaft'));
      await shot(page, `${screen}-shaft`);
      await page.keyboard.press('Escape');
      await sleep(200);
      assert.deepEqual([await title(page), await menu()], [null, true]);
      await page.keyboard.press('Escape');
      await sleep(200);
      assert.equal(await menu(), false);
      await page.keyboard.press('Escape');
      await sleep(600);
      await shot(page, `${screen}-after-escape`);
      await page.context().close();
    }
    if (!builder.db.homestead.spaceId.find(s.spaceId)!.gateOpen) {
      await stand(64, 77);
      await builder.reducers.toggleHomesteadGate({});
    }
    builder.leave();
    const guest = await Client.join('visitor');
    await enter(boss, guest, s.spaceId);
    await teleport(boss, guest, s.spaceId, 59, 75);
    guest.leave();
    const page = await open('visitor', true, true);
    await sleep(2500);
    await noon(page);
    await page.keyboard.press('KeyE');
    await sleep(2500);
    await shot(page, 'phone-sideways-visitor-note');
    await page.context().close();
    pass('E opens every machine and the freight car, and Escape closes one panel after the other');
  };
  if (phases.includes('windows')) await windows();
  if (!phases.includes('browser') && !phases.includes('phone')) {
    await chrome.close();
    console.log('page errors:', errors);
    return;
  }

  const [owner, visitor] = [await Client.join('owner'), await Client.join('visitor')];
  await enter(boss, owner, s.spaceId);
  await enter(boss, visitor, s.spaceId);
  await teleport(boss, owner, s.spaceId, 58, 71);
  await give(boss, owner, { apple: 60, coal: 32 });
  await give(boss, visitor, { apple: 20, wood: 20 });
  const room = 32 - (owner.works!.machines.find((m) => m.id === s.hopper)!.input[0]?.count ?? 0);
  if (room > 0) await owner.act({ op: 'deposit', id: s.hopper, kind: 'apple', count: room });
  const coal = 32 - (owner.works!.machines.find((m) => m.id === s.boiler)!.fuel[0]?.count ?? 0);
  if (coal > 0) await owner.act({ op: 'deposit', id: s.boiler, kind: 'coal', count: coal });
  await teleport(boss, owner, s.spaceId, 62, 71);
  await teleport(boss, visitor, s.spaceId, 58, 75);
  owner.leave();
  visitor.leave();

  // Another stranger, to see what the world makes of it.
  await enter(boss, boss, s.spaceId);
  await teleport(boss, boss, s.spaceId, 72, 76);
  const desktop = async () => {
    const theirs = await open('visitor', false), mine = await open('owner', false);
    await sleep(4000);
    await Promise.all([noon(mine), noon(theirs)]);
    await sleep(500);
    await Promise.all([shot(mine, 'desktop-owner'), shot(theirs, 'desktop-visitor')]);
    await touch(theirs, 59, 73, false);
    await shot(theirs, 'desktop-visitor-press');
    const machine = (id: number) => [...boss.db.visitedMachine.iter()].find((row) => row.id === id)?.stateJson;
    const before = machine(s.press);
    await theirs.mouse.click(933, 609);
    await until('the apples of the visitor', () => machine(s.press) !== before && boss.db.visitedMachine.count() > 0n);
    await sleep(500);
    await shot(theirs, 'desktop-visitor-loaded');
    await theirs.keyboard.press('Escape');
    await sleep(500);
    await touch(theirs, 60, 76, false);
    const mill = machine(s.mill);
    await theirs.mouse.click(...CRANK);
    await until('the stroke of the visitor', () => machine(s.mill) !== mill);
    await shot(theirs, 'desktop-visitor-mill');
    await theirs.keyboard.press('Escape');
    await mine.context().close();
    // Walks straight up into the press; the client must stop where the world does.
    await teleport(boss, visitor, s.spaceId, 59, 75);
    await sleep(1000);
    let apart = 0;
    await theirs.keyboard.down('ArrowUp');
    for (let i = 0; i < 25; i++) { await sleep(100); const at = await stands(theirs); apart = Math.max(apart, Math.abs(at.y - at.worldY)); }
    await theirs.keyboard.up('ArrowUp');
    await sleep(700);
    const end = await stands(theirs);
    console.log('walked into the press from below:', JSON.stringify({ ...end, apart }));
    await shot(theirs, 'desktop-visitor-blocked');
    await theirs.context().close();
  };
  if (phases.includes('browser')) await desktop();

  await teleport(boss, visitor, s.spaceId, 58, 75);
  const phone = await open('visitor', true);
  await sleep(4000);
  await noon(phone);
  await sleep(500);
  await shot(phone, 'phone-visitor');
  await touch(phone, 59, 73, true);
  await shot(phone, 'phone-visitor-press');
  await chrome.close();
  console.log('page errors:', errors);
}

const boss = await Client.join('admin');
const readState = () => JSON.parse(readFileSync(stateFile, 'utf8')) as State;
try {
  if (['setup', 'rules', 'train'].some((phase) => phases.includes(phase))) {
    const owner = await Client.join('owner');
    if (phases.includes('setup') && !existsSync(stateFile)) await setup(boss, owner);
    if (phases.includes('rules') || phases.includes('train')) {
      const visitor = await Client.join('visitor');
      if (phases.includes('rules')) await rules(boss, owner, visitor, readState());
      if (phases.includes('train')) await train(boss, owner, visitor, readState());
      visitor.leave();
    }
    owner.leave();
  }
  if (['browser', 'phone', 'windows'].some((phase) => phases.includes(phase))) await browser(boss, readState());
} finally {
  boss.leave();
}
