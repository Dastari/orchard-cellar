import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { tables } from '@orchard/world-bindings';
import type { ShipHelm as ShipHelmTableRow } from '@orchard/world-bindings/types';
import {
  AUTHORITY_TICK_MS, CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID, boatLanding, bootstrapContentRegistry, cargoAddress, dockTiles, landingKind, positionCollides, isWeatherMode, isWindDirectionMode, runtimeHearthFerryNetwork,
  type CollisionMap, type Shore, type Vec2Fixed,
} from '@orchard/sim';
import { DEFAULT_FREIGHT_PORTS } from '@orchard/sim/living/freight';
import { wayOff } from '@orchard/sim/landing';
import { HEADING_TURN, anchorRefusal, headingFacing, keptOpen, sailingShip, shipClear, startSailing } from '@orchard/sim/sailing';
import { pacedShip, travelPace } from '@orchard/sim/travel-pace';
import { sailingWeather, seaOf } from '@orchard/sim/sea-streams';
import { LatencyInjector } from '../packages/client/src/net/netcode.js';
import { ShipHelm, helmRow } from '../packages/client/src/ship-helm.js';
import { assembleChunkLiveIslandRuntime, composeChunkIslandCollision } from '../packages/world/src/content/chunk-authority-runtime.js';
import { connectWorld, loadMaterialized, subscribeChunkInputs, withTimeout, type WorldConnection } from './chunk-authority-live-rows.js';
import { publishFixtureMap } from './chunk-fixture-publication.js';
import { planSloopRouteToPort, simplifySloopWaypoints, tileCenterFixed, tileOfFixed } from './freight-voyage-helpers.js';
import { TrialPilot } from './sailing-trial-pilot.js';

/**
 * Two players sail their sloops in a real world at the same time, with the same helm the game client uses: one over a good line, one over a slow and
 * uneven one that breaks at full sail. Run with WORLD_CHECK=sailing-trial scripts/freight-voyage-run.sh <live-map.json>.
 */
const port = Number(process.argv[2]), mapPath = process.argv[3]!;
assert(Number.isInteger(port) && port > 3000 && port <= 65535, 'Expected valid loopback port');
const target = { host: `http://127.0.0.1:${port}`, database: `orchard-freight-voyage-${port}` };
const registry = bootstrapContentRegistry(), ship = pacedShip(sailingShip('orchard_sloop')!, travelPace(registry)), keepOpen = keptOpen(runtimeHearthFerryNetwork(registry), TOPSIDE_SPACE_ID);
interface Tile { readonly tileX: number; readonly tileY: number }
const began = performance.now();
const QUAY = DEFAULT_FREIGHT_PORTS['orchard:quay']!, START = [[222, 401], [223, 403], [221, 403]] as const;
/** Where the two lie at the end, further than a step from the dock south of here. `requireBoatWater` proves it on the map of the trial. */
const BERTH = { guest: tileCenterFixed(446, 289), owner: tileCenterFixed(450, 289) };
const round = (value: number) => Math.round(value * 10) / 10;

/** The clock of the world, as soon as somebody hears it. */
let worldTick = (): bigint | undefined => undefined;
/** Waits in the time of the world: on a busy computer it runs slower than the clock on the wall, and ships with it. A world that stands still fails after six times as long. */
async function until(label: string, check: () => boolean, timeoutMs = 60_000): Promise<void> {
  const from = Date.now(), first = worldTick(); let told = 0;
  for (; !check(); await sleep(40)) {
    if (Date.now() - from > (told + 1) * 20_000) { told += 1; console.log(`  still waiting for ${label}:`, { seconds: told * 20, ticks: [owner, guest].map(({ world }) => world?.connection.db.worldClock.id.find(0)?.authorityTick), from: first }); }
    const wall = Date.now() - from, now = worldTick(), gone = first === undefined || now === undefined ? wall : Number(now - first) * AUTHORITY_TICK_MS;
    if (gone > timeoutMs || wall > timeoutMs * 6) throw Error(`Timeout waiting for ${label}: ${wall} ms, ${gone} ms in the world`);
  }
}

class Sailor {
  world!: WorldConnection; boatId = 0n; row: ShipHelmTableRow | null = null; helm!: ShipHelm; pilot: TrialPilot | null = null;
  readonly corrections: number[] = []; sent = 0; steps = 0; refused = '';
  private pulse?: NodeJS.Timeout; private clock?: NodeJS.Timeout; private latency!: LatencyInjector;
  constructor(readonly index: number, readonly name: string, private readonly lagMs: number, private readonly jitterMs: number) {}
  get db() { return this.world.connection.db; }
  get reducers() { return this.world.connection.reducers; }
  get boat() { return this.db.worldNpc.id.find(this.boatId); }
  get place() { return this.db.playerPosition.identity.find(this.world.identity)!; }
  get hold() { return [...this.db.ownShipHolds.iter()].find(row => row.boatId === this.boatId); }
  get cargo() { return JSON.stringify([...this.hold?.cells ?? []].sort((a, b) => a.index - b.index).map(({ index, itemKind, quantity, durability, lit }) => [index, itemKind, quantity, durability, lit])); }

  async join(): Promise<void> {
    const { token } = JSON.parse(readFileSync(`identity-${this.index}.json`, 'utf8')) as { token: string };
    const world = this.world = await connectWorld(target, token, 60_000), { connection } = world;
    this.latency = new LatencyInjector(this.lagMs, this.jitterMs); this.row = null;
    this.helm = new ShipHelm((boatId, sequence, order) => {
      this.sent += 1;
      void this.latency.outgoing(() => connection.reducers.steerShip({ boatId, sequence, ...order })).catch(error => { if (connection.isActive) this.refused = String(error); });
    });
    await connection.reducers.acknowledgeInventoryProtocol({ version: CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION });
    this.pulse = setInterval(() => { void connection.reducers.heartbeat({ active: true }).catch(() => undefined); }, 5_000);
    const hear = (row: ShipHelmTableRow) => this.latency.incoming(() => { if (row.boatId === this.boatId) this.row = row; });
    connection.db.shipHelm.onInsert((_, row) => hear(row));
    connection.db.shipHelm.onUpdate((_, _old, row) => hear(row));
    await withTimeout(`sailing_subscription_${this.index}`, new Promise<void>((resolve, reject) => {
      connection.subscriptionBuilder().onApplied(() => resolve()).onError(() => reject(Error('subscription failed'))).subscribe([
        tables.worldNpc.where(row => row.kind.eq('orchard_sloop')), tables.worldNpc.where(row => row.kind.eq('boat')), tables.shipHelm, tables.playerPosition, tables.ownPlayerContainerCells, tables.ownShipHolds,
        tables.worldClock, tables.worldEnvironment, tables.worldWind, tables.contentHead, tables.ownAdminMutationPreviews,
      ]);
    }), 60_000);
  }
  leave(): void { this.ashore(); clearInterval(this.pulse); this.world.connection.disconnect(); }
  /** The loop of the game client: sixty steps a second. */
  aboard(water: CollisionMap): void {
    const began = performance.now(); let done = 0;
    this.clock = setInterval(() => {
      for (const due = Math.floor((performance.now() - began) * .06); done < due; done += 1) {
        const { row, helm } = this, mode = this.db.worldWind.id.find(0)?.direction ?? 'auto', state = helm.state;
        const sky = this.db.worldEnvironment.id.find(0), weatherMode = sky?.weatherMode ?? 'auto';
        // As the client asks: by the calendar, with the streams and the swell of this sea.
        const weather = sailingWeather(seaOf(registry, TOPSIDE_SPACE_ID), isWeatherMode(weatherMode) ? weatherMode : 'auto', isWindDirectionMode(mode) ? mode : 'auto', sky?.calendarTick ?? this.db.worldClock.id.find(0)?.authorityTick ?? 0n, { legs: 0, trim: 0 });
        const result = helm.update({
          boatId: this.boatId, ship, row: row === null ? null : helmRow(row), mine: row?.pilot?.toHexString() === this.world.identityHex,
          direction: state === null || this.pilot === null ? 'idle' : this.pilot.hold(helm, state, ship), water, keepOpen, weather,
        });
        this.steps += 1;
        if (result?.corrected != null) this.corrections.push(Math.hypot(result.corrected.to.x - result.corrected.from.x, result.corrected.to.y - result.corrected.from.y) / 16);
        if (helm.state !== null && !shipClear(ship, helm.state, water)) this.refused = 'the predicted hull is in the land';
      }
    }, 8);
  }
  ashore(): void { clearInterval(this.clock); }
  private input = BigInt(Date.now()); private tick = 0n;
  private async go(direction: string): Promise<void> {
    this.input += 1n; const due = BigInt(Math.floor((performance.now() - began) * .06)) + 1n; this.tick = due > this.tick ? due : this.tick + 1n;
    await this.reducers.setInput({ direction, sequence: this.input, clientTick: this.tick, sprinting: false });
  }
  /** Rows to the middle of a tile beside this one, as a player holds a key down. */
  async row1({ tileX, tileY }: Tile): Promise<void> {
    const goal = tileCenterFixed(tileX, tileY), end = Date.now() + 15_000, near = 40;
    for (;;) {
      const dx = goal.x - this.place.x, dy = goal.y - this.place.y;
      if (Math.abs(dx) <= near && Math.abs(dy) <= near) break;
      if (Date.now() > end) throw Error(`Timeout rowing to ${tileX},${tileY} from ${JSON.stringify(tileOfFixed(this.place))}`);
      await this.go(Math.abs(dx) > near ? dx > 0 ? 'right' : 'left' : dy > 0 ? 'down' : 'up'); await sleep(50);
    }
    await this.go('idle'); await sleep(120);
  }
  /** Takes the helm for one order: the anchor. */
  async sendAnchor(): Promise<void> {
    const sequence = (this.db.shipHelm.boatId.find(this.boatId)?.sequence ?? 0) + 1;
    await this.reducers.steerShip({ boatId: this.boatId, sequence, throttle: ship.neutral, steer: 0, pole: 0, anchor: 1 });
  }
  summary() {
    const sorted = [...this.corrections].sort((a, b) => a - b), at = (part: number) => round(sorted[Math.floor((sorted.length - 1) * part)] ?? 0);
    return { reports: 'corrected ' + sorted.length, half: at(.5), most95: at(.95), most: at(1), sent: this.sent, seconds: round(this.steps / 60), backedOff: this.pilot?.backed };
  }
}
/** The shortest way over water for a rowing boat, without the first tile, until `there`. */
function overWater(shore: Shore, from: Tile, there: (tile: Tile) => boolean): Tile[] {
  const key = ({ tileX, tileY }: Tile) => `${tileX},${tileY}`, came = new Map<string, Tile | null>([[key(from), null]]), queue = [from];
  for (const tile of queue) {
    if (there(tile)) { const way: Tile[] = []; for (let at: Tile | null = tile; at !== null && at !== from; at = came.get(key(at)) ?? null) way.unshift(at); return way; }
    if (queue.length > 20_000) break;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) { const next = { tileX: tile.tileX + dx, tileY: tile.tileY + dy }; if (!came.has(key(next)) && !positionCollides(tileCenterFixed(next.tileX, next.tileY), shore.water)) { came.set(key(next), tile); queue.push(next); } }
  }
  throw Error(`Expected a way over water from ${key(from)}`);
}
const wayToLanding = (shore: Shore, from: Tile): Tile[] => overWater(shore, from, ({ tileX, tileY }) => typeof boatLanding(tileCenterFixed(tileX, tileY), 'down', shore) !== 'string');
const wayBetween = (shore: Shore, from: Tile, to: Tile, near: number): Tile[] => overWater(shore, from, ({ tileX, tileY }) => Math.hypot(tileX - to.tileX, tileY - to.tileY) <= near);
const owner = new Sailor(0, 'good line', 8, 4), guest = new Sailor(1, 'slow line', 125, 50);

let serial = 0;
type Slot = { area: string; index: number; itemKind: string; quantity: number };
async function admin(who: Sailor, change: Slot | { spaceId: number; tileX: number; tileY: number }): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    const clientMutationId = `sailing-trial-${Date.now()}-${serial++}`;
    const apply = async (preview?: { baseVersion: string; fingerprint: string }) => {
      const common = { clientMutationId, reason: 'Sailing trial setup', dryRun: preview === undefined, previewFingerprint: preview?.fingerprint, identity: who.world.identity };
      if (!('area' in change)) return owner.reducers.adminTeleportPlayer({ ...common, ...change, expectedBaseVersion: preview?.baseVersion ?? '' });
      const { area, index, itemKind, quantity } = change;
      const version = async () => (JSON.parse(await owner.world.connection.procedures.adminPlayerInventory({ identity: who.world.identityHex })) as { version: string }).version;
      return owner.reducers.adminSetSlot({ ...common, area, index, stack: { itemKind, quantity, durability: undefined }, expectedBaseVersion: preview?.baseVersion ?? await version() });
    };
    try {
      await apply();
      const find = () => [...owner.db.ownAdminMutationPreviews.iter()].find(row => row.clientMutationId === clientMutationId);
      await until('admin preview', () => find() !== undefined);
      return void await apply(find()!);
    } catch (error) { if (attempt >= 60 || !/admin_world_revision_conflict|admin_preview_stale|admin_version_conflict/.test(String(error))) throw error; }
  }
}
const topside = (tileX: number, tileY: number) => ({ spaceId: TOPSIDE_SPACE_ID, tileX, tileY });

async function launch(who: Sailor): Promise<void> {
  await admin(who, { area: 'hotbar', index: 0, itemKind: 'orchard_sloop', quantity: 1 });
  await admin(who, topside(219, 401));
  await who.reducers.selectHotbar({ slot: 0 });
  const before = new Set([...who.db.worldNpc.iter()].map(({ id }) => id));
  let refusal: unknown;
  for (const [tileX, tileY] of START) {
    try { await who.reducers.useSelected({ verb: 'place', targetKind: '', entityId: 0n, tileX, tileY, actionId: '', quantity: 0, phase: '', aimX: 0, aimY: 0, chargeMs: 0, equipmentIndex: 0 }); refusal = undefined; break; }
    catch (error) { refusal = error; }
  }
  if (refusal !== undefined) throw refusal;
  await until('the launched sloop', () => [...who.db.worldNpc.iter()].some(({ id }) => !before.has(id)));
  who.boatId = [...who.db.worldNpc.iter()].find(({ id }) => !before.has(id))!.id;
  await who.reducers.interactHorse({ horseId: who.boatId });
  await until('the boarded sloop', () => who.boat?.rider?.toHexString() === who.world.identityHex && who.hold !== undefined);
}
const wayTo = (water: CollisionMap, from: Vec2Fixed, end: Vec2Fixed) => {
  // The ship lies free, but the middle of its tile need not be: then the way begins on the next one.
  const { tileX, tileY } = tileOfFixed(from), near = [[0, 0], [1, 0], [0, -1], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, -1], [-1, 1], [2, 0], [0, -2], [0, 2], [-2, 0]] as const;
  for (const [x, y] of near) { const tiles = planSloopRouteToPort(water, { tileX: tileX + x, tileY: tileY + y }, QUAY); if (tiles !== null) return [...simplifySloopWaypoints(water, tiles, 40).slice(1), end]; }
  throw Error('Expected a way over water');
};

/** A pilot stops anywhere within a tile and a half of the end of its way. Wherever that is, and however the ship points, its captain has to need the rowing boat. */
function requireBoatWater(who: string, berth: Vec2Fixed, shore: Shore): void {
  const near = 1.5 * TILE_SIZE_FIXED, step = TILE_SIZE_FIXED / 4;
  for (let dx = -near; dx <= near; dx += step) for (let dy = -near; dy <= near; dy += step) for (let turn = 0; turn < 8 && Math.hypot(dx, dy) <= near; turn += 1) {
    const lies = startSailing(ship, { x: berth.x + dx, y: berth.y + dy, heading: turn * HEADING_TURN / 8 });
    if (!shipClear(ship, lies, shore.water)) continue;
    assert.equal(anchorRefusal(lies, ship, shore.water, keepOpen), null, `The berth of the ${who} must hold an anchor`);
    assert.equal(wayOff({ x: lies.x, y: lies.y, kind: 'orchard_sloop' }, headingFacing(lies.heading), { ...lies, anchor: 'down' }, shore, keepOpen).by, 'boat', `The berth of the ${who} is so near a dock that people step off on foot`);
  }
}

async function run(): Promise<void> {
  await owner.join(); await guest.join();
  worldTick = () => owner.db.worldClock.id.find(0)?.authorityTick;
  await subscribeChunkInputs(owner.world);
  await publishFixtureMap(owner.world, readFileSync(mapPath, 'utf8').trim(), 0, `${process.cwd()}/fixture`);
  await owner.reducers.setChunkAuthority({ mode: 'on' });
  const made = await loadMaterialized(`${process.cwd()}/fixture/chunks`), blobs = new Map(made.blobs.map(({ contentHash, bytes }) => [contentHash, bytes]));
  const island = assembleChunkLiveIslandRuntime(made.manifest, hash => blobs.get(hash), registry);
  assert(island.complete);
  const water = composeChunkIslandCollision(island, 'water');
  const docks = dockTiles(island.staticView), shore: Shore = { ground: composeChunkIslandCollision(island, 'ground'), water, docks, biomeAt: (x, y) => island.staticView.biomeAt(x, y) };
  for (const [who, berth] of Object.entries(BERTH)) requireBoatWater(who, berth, shore);

  // --- A full hold, and the guest takes the helm -----------------------------------------------------------------------------
  await launch(guest);
  const capacity = guest.hold!.capacity;
  for (let index = 0; index < capacity; index += 1) {
    await admin(guest, { area: 'backpack', index: 1, itemKind: index % 2 === 0 ? 'plank' : 'apple', quantity: index + 1 });
    await guest.reducers.moveInventoryItem({ fromContainer: 'backpack', fromIndex: 1, toContainer: cargoAddress(guest.hold!.id), toIndex: index, quantity: index + 1 });
  }
  await until('a full hold', () => guest.hold?.cells.length === capacity);
  const cargo = guest.cargo;
  console.log(`PASS the sloop lies at the quay with all ${capacity} places of its hold full`);
  assert.equal([...owner.db.shipHelm.iter()].length, 0, 'A boat that nobody steers the new way must have no row');
  guest.aboard(water);
  await until('the helm', () => guest.helm.state !== null, 10_000);
  guest.pilot = new TrialPilot(wayTo(water, guest.place, BERTH.guest));
  await until('full sail', () => (guest.row?.speed ?? 0) > ship.topSpeed / 2, 30_000);
  await assert.rejects(guest.reducers.interactHorse({ horseId: guest.boatId }), /ship_under_way/);
  console.log('PASS the ship sails, and nobody steps off while it does');

  // --- The owner follows, and the guest's line breaks at full sail -------------------------------------------------------------
  await launch(owner);
  owner.aboard(water);
  await until('the second helm', () => owner.helm.state !== null, 10_000);
  owner.pilot = new TrialPilot(wayTo(water, owner.place, BERTH.owner));
  await until('two ships under sail', () => (owner.row?.speed ?? 0) > ship.topSpeed / 2, 30_000);
  await until('full sail before the break', () => (guest.row?.throttle ?? 0) === 2 && (guest.row?.speed ?? 0) > ship.topSpeed * .7, 40_000);
  const seen = () => owner.db.shipHelm.boatId.find(guest.boatId)!, broke = seen(), brokeAt = performance.now();
  console.log('Both under sail:', { guest: guest.summary(), owner: owner.summary() });
  guest.leave();
  await until('the sails to come down by themselves', () => seen().throttle === 0 && seen().speed === 0, 15_000).catch(error => { const { speed, throttle, x, y, authorityTick } = seen(); console.log({ speed, throttle, x, y, authorityTick, now: owner.db.worldClock.id.find(0)?.authorityTick, brokeAt: broke.authorityTick }); throw error; });
  const drifted = Math.hypot(seen().x - broke.x, seen().y - broke.y) / TILE_SIZE_FIXED, rest = { x: seen().x, y: seen().y };
  console.log('PASS the line broke at full sail:', { stillAfterSeconds: round(Number(worldTick()! - broke.authorityTick) * AUTHORITY_TICK_MS / 1000), onTheWall: round((performance.now() - brokeAt) / 1000), driftedTiles: round(drifted) });
  await sleep(1_500);
  assert.deepEqual({ x: seen().x, y: seen().y }, rest, 'A ship at rest must stay where it is');

  await guest.join();
  await until('the ship again', () => guest.boat !== undefined && guest.boat !== null && guest.hold !== undefined);
  assert.equal(guest.boat!.rider?.toHexString(), guest.world.identityHex, 'Coming back must find the pilot aboard');
  assert.deepEqual({ x: guest.place.x, y: guest.place.y }, rest);
  assert.equal(guest.cargo, cargo, 'The hold must be as before');
  guest.aboard(water);
  guest.pilot = new TrialPilot(wayTo(water, guest.place, BERTH.guest));

  // --- Both arrive -----------------------------------------------------------------------------------------------------------
  await until('both ships at the Orchard quay', () => guest.pilot!.arrived && owner.pilot!.arrived, 150_000);
  // An arrived pilot has only given the order to stop. A slow world hears it later, so the ships are waited for and not the wall clock.
  await until('both ships to lie still', () => [guest, owner].every(({ row, helm }) => row?.speed === 0 && helm.state?.speed === 0), 15_000);
  await sleep(600);
  for (const who of [guest, owner]) {
    const { x, y, heading, speed } = who.row!, there = who.helm.state!;
    assert.deepEqual([there.x, there.y, there.heading, there.speed], [x, y, heading, speed], `${who.name}: ship and prediction must lie at the same place`);
    assert.deepEqual([who.place.x, who.place.y, who.boat!.x, who.boat!.y], [x, y, x, y], `${who.name}: pilot, boat and helm must be together`);
    assert.equal(who.refused, '');
    console.log(`PASS ${who.name} arrived:`, { tileX: round(x / TILE_SIZE_FIXED), tileY: round(y / TILE_SIZE_FIXED), ...who.summary() });
  }

  // --- Anchor, going ashore in the rowing boat, and boarding again -----------------------------------------------------------
  assert.equal(guest.helm.anchor(), null, 'The anchor must hold at the Orchard quay');
  await until('the anchor', () => guest.row?.anchor === 'down', 10_000);
  const lying = { x: guest.row!.x, y: guest.row!.y };
  guest.pilot = null; guest.ashore();
  // The dock is too far away from here, so the ship puts out its boat.
  const rowed = (who: Sailor) => [...who.db.worldNpc.iter()].find(({ kind, rider }) => kind === 'boat' && rider?.toHexString() === who.world.identityHex);
  await guest.reducers.interactHorse({ horseId: guest.boatId });
  await until('the guest in the boat of the ship', () => guest.boat?.rider === undefined && rowed(guest) !== undefined);
  await until('the empty helm', () => seen().pilot === undefined, 10_000); assert.equal(seen().anchor, 'down');
  const boatId = rowed(guest)!.id; assert.notDeepEqual({ x: guest.place.x, y: guest.place.y }, lying);
  console.log('PASS the ship at anchor puts out its boat:', tileOfFixed(guest.place));
  const lies = tileOfFixed(guest.place), way = wayToLanding(shore, lies); console.log('Rowing', way.length, 'tiles to', way.at(-1) ?? lies);
  for (const tile of way) await guest.row1(tile);
  const beached = { x: guest.place.x, y: guest.place.y };
  await guest.reducers.interactHorse({ horseId: boatId });
  await until('the guest ashore', () => rowed(guest) === undefined && (guest.place.x !== beached.x || guest.place.y !== beached.y));
  const stands = tileOfFixed(guest.place); assert.notEqual(landingKind(shore, stands.tileX, stands.tileY), null, 'Nobody gets off but at a landing');
  assert.deepEqual({ x: guest.boat!.x, y: guest.boat!.y }, lying, 'The ship waits at its anchor');
  console.log('PASS ashore at a landing:', { ...stands, kind: landingKind(shore, stands.tileX, stands.tileY) });
  // Somebody else may take neither the boat nor the ship.
  owner.pilot = null; owner.ashore(); assert.equal(owner.helm.anchor(), null);
  owner.leave(); await owner.join(); await until('the other captain again', () => owner.boat !== undefined && owner.boat !== null); await owner.sendAnchor();
  await until('the other anchor', () => owner.db.shipHelm.boatId.find(owner.boatId)?.anchor === 'down', 15_000);
  await owner.reducers.interactHorse({ horseId: owner.boatId });
  await until('the other captain in a boat', () => rowed(owner) !== undefined, 15_000).catch(error => {
    const { x, y } = owner.place, at = tileOfFixed(owner.place);
    console.log('The other captain:', { x, y, ...at, landing: landingKind(shore, at.tileX, at.tileY), ship: { x: owner.boat?.x, y: owner.boat?.y, rider: owner.boat?.rider?.toHexString().slice(0, 8), facing: owner.boat?.facing },
      boats: [...owner.db.worldNpc.iter()].filter(({ kind }) => kind === 'boat').map(({ id, x: boatX, y: boatY, rider }) => ({ id, boatX, boatY, rider: rider?.toHexString().slice(0, 8) })), me: owner.world.identityHex.slice(0, 8) });
    throw error;
  });
  const beside = guest.boat!; for (const tile of wayBetween(shore, tileOfFixed(owner.place), tileOfFixed(beside), 3)) await owner.row1(tile);
  await assert.rejects(owner.reducers.interactHorse({ horseId: guest.boatId }), /crew_is_ashore/); console.log('PASS nobody else boards the waiting ship');
  // Back the same way.
  await guest.reducers.interactHorse({ horseId: boatId }); await until('the guest in the boat again', () => rowed(guest)?.id === boatId);
  for (const tile of [...way.slice(0, -1).reverse(), lies]) await guest.row1(tile);
  await guest.reducers.interactHorse({ horseId: guest.boatId });
  await until('the guest aboard again', () => guest.boat?.rider?.toHexString() === guest.world.identityHex);
  await until('the boat aboard too', () => guest.db.worldNpc.id.find(boatId) == null, 10_000);
  console.log('PASS back aboard, and the boat with them');
  guest.helm.update(null); guest.aboard(water);
  await until('the helm again', () => guest.helm.state?.anchor === 'down', 10_000);
  assert.equal(guest.helm.anchor(), null);
  await until('the anchor up', () => guest.row?.anchor === 'up', 10_000);
  assert.deepEqual({ x: guest.boat!.x, y: guest.boat!.y }, lying);
  assert.equal(guest.cargo, cargo, 'The hold must be as before the voyage');
  console.log('PASS anchor, a trip ashore, boarding again, and the hold as it was');
}
try { await run(); } finally { for (const who of [owner, guest]) { try { who.leave(); } catch { /* It never joined. */ } } }
