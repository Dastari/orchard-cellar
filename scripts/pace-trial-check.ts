import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { tables } from '@orchard/world-bindings';
import {
  CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION, HUNTERS_STRIDE_PERCENT, SIM_STEPS_PER_AUTHORITY_TICK, TILE_SIZE_FIXED, TOPSIDE_SPACE_ID, besideWalkers, bootstrapContentRegistry, commitEnemyAttack,
  footPermille, hearthEnemyAttack, horsePermille, mountedPermille, movePlayerAtSpeedPermille, runtimeHearthEnemyDefinition, tilesPerSecond, travelPace, warningTicks,
  type CollisionMap, type Direction, type PlayerState,
} from '@orchard/sim';
import { assembleChunkLiveIslandRuntime, composeChunkIslandCollision } from '../packages/world/src/content/chunk-authority-runtime.js';
import { connectWorld, loadMaterialized, subscribeChunkInputs, withTimeout, type WorldConnection } from './chunk-authority-live-rows.js';
import { publishFixtureMap } from './chunk-fixture-publication.js';

/**
 * How fast everybody really is in a real world. One player walks, runs, goes low, rides, learns the skills for it and is chased; the other one looks on.
 * Every leg is predicted with the functions of the game client and must end on exactly the same place in the world.
 * Run with WORLD_CHECK=pace-trial scripts/freight-voyage-run.sh <live-map.json>.
 */
const port = Number(process.argv[2]), mapPath = process.argv[3]!;
assert(Number.isInteger(port) && port > 3000 && port <= 65535, 'Expected valid loopback port');
const target = { host: `http://127.0.0.1:${port}`, database: `orchard-freight-voyage-${port}` }, registry = bootstrapContentRegistry(), pace = travelPace(registry);
const run = { permille: 1_250, plain: 1_250 }, round = (value: number) => Math.round(value * 100) / 100;
type Step = readonly [direction: Direction, x: number, y: number];
const WAYS: readonly Step[] = [['right', 1, 0], ['left', -1, 0], ['down', 0, 1], ['up', 0, -1]];

async function until(label: string, check: () => boolean, timeoutMs = 20_000): Promise<void> {
  for (const end = Date.now() + timeoutMs; !check(); await sleep(25)) if (Date.now() > end) throw Error(`Timeout waiting for ${label}`);
}

class Player {
  world!: WorldConnection; private input = 0n; private tick = 0n; private began = 0; private pulse?: NodeJS.Timeout;
  constructor(readonly index: number) {}
  get db() { return this.world.connection.db; }
  get reducers() { return this.world.connection.reducers; }
  async join(): Promise<void> {
    const { token } = JSON.parse(readFileSync(`identity-${this.index}.json`, 'utf8')) as { token: string };
    this.world = await connectWorld(target, token, 60_000); this.began = performance.now();
    const { connection } = this.world;
    await connection.reducers.acknowledgeInventoryProtocol({ version: CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION });
    this.pulse = setInterval(() => { void connection.reducers.heartbeat({ active: true }).catch(() => undefined); }, 5_000);
    await withTimeout('pace_subscription', new Promise<void>((resolve, reject) => {
      connection.subscriptionBuilder().onApplied(() => resolve()).onError(() => reject(Error('subscription failed')))
        .subscribe([tables.worldNpc, tables.enemyAttack, tables.playerPosition, tables.worldClock, tables.ownPlayerSkillNodes, tables.ownAdminMutationPreviews]);
    }), 60_000);
  }
  leave(): void { clearInterval(this.pulse); this.world.connection.disconnect(); }
  place(identity = this.world.identity) { return this.db.playerPosition.identity.find(identity)!; }
  /** Holds a direction for so many steps of a sixtieth second, and says so ten times a second, as the client does. */
  async hold(direction: Direction, steps: number, gait: 'walk' | 'run' | 'low' = 'walk', stop = true): Promise<void> {
    const say = (way: string) => this.reducers.setMovement({ direction: way, sequence: this.input += 1n, clientTick: this.tick, sprinting: gait === 'run', low: gait === 'low' });
    this.tick = BigInt(Math.max(Number(this.tick) + 1, Math.floor((performance.now() - this.began) * .06)));
    const from = performance.now(); await say(direction);
    for (let done = 0; done < steps;) {
      const next = Math.min(6, steps - done); done += next; this.tick += BigInt(next);
      await sleep(Math.max(0, from + done / .06 - performance.now())); await say(done === steps && stop ? 'idle' : direction);
    }
  }
}
const owner = new Player(0), guest = new Player(1);

let serial = 0;
type Common = { clientMutationId: string; reason: string; dryRun: boolean; previewFingerprint: string | undefined; expectedBaseVersion: string; identity: WorldConnection['identity'] };
async function admin(apply: (common: Common) => Promise<unknown>, version: () => Promise<string> = async () => ''): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    const clientMutationId = `pace-trial-${Date.now()}-${serial++}`, common = { clientMutationId, reason: 'Pace trial setup', identity: guest.world.identity };
    try {
      await apply({ ...common, dryRun: true, previewFingerprint: undefined, expectedBaseVersion: await version() });
      const seen = () => [...owner.db.ownAdminMutationPreviews.iter()].find(row => row.clientMutationId === clientMutationId);
      await until('admin preview', () => seen() !== undefined);
      return void await apply({ ...common, dryRun: false, previewFingerprint: seen()!.fingerprint, expectedBaseVersion: seen()!.baseVersion });
    } catch (error) { if (attempt >= 40 || !/revision_conflict|preview_stale|version_conflict/.test(String(error))) throw error; }
  }
}
const progress = async () => (JSON.parse(await owner.world.connection.procedures.adminPlayerSnapshot({ identity: guest.world.identityHex })) as { version: string }).version;
async function bring(tileX: number, tileY: number): Promise<void> {
  await admin(common => owner.reducers.adminTeleportPlayer({ ...common, spaceId: TOPSIDE_SPACE_ID, tileX, tileY }));
  await until('the arrival', () => { const { x, y } = guest.place(); return Math.hypot(x / TILE_SIZE_FIXED - tileX - .5, y / TILE_SIZE_FIXED - tileY - .5) < 2; }); await sleep(300);
}
const taught = new Set<string>();
/** Buys the road to a skill, and that one to its end. */
async function learn(track: 'combat' | 'explorer' | 'farming', road: readonly string[], ranks = 3): Promise<void> {
  if (!taught.has(track)) {
    taught.add(track); await admin(common => owner.reducers.adminSetSkillLevel({ ...common, track, level: 12 }), progress);
    await admin(common => owner.reducers.adminGrantSkillPoints({ ...common, track, points: 20 }), progress);
  }
  for (const nodeId of [...road, ...Array<string>(ranks - 1).fill(road.at(-1)!)]) await guest.reducers.purchaseSkillNode({ nodeId });
  await until('the skill', () => [...guest.db.ownPlayerSkillNodes.iter()].some(row => row.nodeId === road.at(-1) && row.rank === ranks));
}
const predict = (from: { x: number; y: number }, [direction]: Step, steps: number, permille: number, map: CollisionMap): PlayerState => {
  let player: PlayerState = { position: { x: from.x, y: from.y }, facing: direction, moving: false, location: 'estate' };
  for (let step = 0; step < steps; step += 1) player = movePlayerAtSpeedPermille(player, direction, map, permille);
  return player;
};
/** The way that is free for a whole leg, with room beside it. */
function freeWay(from: { x: number; y: number }, steps: number, permille: number, land: CollisionMap): Step | undefined {
  const open = { width: land.width, height: land.height, blocked: new Uint8Array(land.width * land.height) };
  return WAYS.find(way => [-1, 0, 1].every(aside => {
    const start = { x: from.x + (way[2] === 0 ? 0 : aside * 200), y: from.y + (way[1] === 0 ? 0 : aside * 200) }, there = predict(start, way, steps + 20, permille, land).position, free = predict(start, way, steps + 20, permille, open).position;
    return there.x === free.x && there.y === free.y;
  }));
}

async function leg(name: string, gait: 'walk' | 'run' | 'low', permille: number, land: CollisionMap, steps = 120, tries = 5): Promise<void> {
  const from = { ...guest.place() }, way = freeWay(from, steps, permille, land); assert(way, `Expected a free way for ${name}`);
  const expected = predict(from, way, steps, permille, land).position, seen: number[] = [];
  const watch = owner.db.playerPosition; let last = from;
  const look = (_: unknown, _old: unknown, row: ReturnType<Player['place']>) => { if (row.identity.isEqual(guest.world.identity)) { seen.push((row.x - last.x) * way[1] + (row.y - last.y) * way[2]); last = row; } };
  watch.onUpdate(look); await guest.hold(way[0], steps, gait);
  const ends = () => guest.place().x === expected.x && guest.place().y === expected.y;
  await until('the end', ends, 4_000).catch(() => undefined);
  if (!ends()) {
    // A world that stalls for a moment lets steps go that come too late, always a whole message of them. The place must fit exactly even then.
    watch.removeOnUpdate(look);
    const { x, y } = guest.place(), lost = [6, 12, 18, 24, 30, 36].find(less => { const { position } = predict(from, way, steps - less, permille, land); return position.x === x && position.y === y; });
    assert(lost !== undefined && tries > 1, `Expected ${name} to end at ${JSON.stringify(expected)} and not at ${JSON.stringify({ x, y })}, from ${from.x},${from.y}`);
    console.log(`AGAIN ${name}: the host stalled and let ${lost} steps go`); return leg(name, gait, permille, land, steps, tries - 1);
  }
  await sleep(150); watch.removeOnUpdate(look);
  assert(seen.every(step => step >= 0), 'Whoever looks on must never see a step back');
  const tiles = (Math.abs(expected.x - from.x) + Math.abs(expected.y - from.y)) / TILE_SIZE_FIXED, moved = seen.filter(step => step > 0);
  console.log(`PASS ${name}: ${round(tiles)} tiles in ${steps / 60} s = ${round(tiles / steps * 60)} a second (planned ${round(tilesPerSecond(permille))}); client and world end on the same place; the other player saw ${moved.length} moves, ${Math.min(...moved)} to ${Math.max(...moved)} parts each`);
}

async function chased(encounterId: string, enemyId: string): Promise<void> {
  const encounter = registry.encounters.get(`encounter:${encounterId}`)!, member = encounter.members.find(({ enemy }) => enemy === `enemy:${enemyId}`)!;
  const enemy = runtimeHearthEnemyDefinition(registry, enemyId)!, share = enemy.speedPermille;
  // What the warnings of its attacks were timed to at a pace of a thousand.
  const plain = [0, 1, 2].map(cycle => { const { pattern, maximumRange } = hearthEnemyAttack(enemy, cycle); return commitEnemyAttack(pattern, 0n, 0n, { x: 0, y: 0 }, { x: TILE_SIZE_FIXED, y: 0 }, maximumRange).tellTicks; });
  const steps: number[] = [], others = new Map<string, number[]>(), tells = new Set<number>(), was = new Map<bigint, { x: number; y: number; tick: bigint }>();
  await bring(member.tileX - 5, member.tileY);
  const near = () => [...guest.db.worldNpc.iter()].filter(npc => npc.id >= 8_900_000_000_000n && npc.spaceId === TOPSIDE_SPACE_ID && Math.hypot(npc.x / TILE_SIZE_FIXED - member.tileX, npc.y / TILE_SIZE_FIXED - member.tileY) < 12);
  for (const end = Date.now() + 25_000, toward = { at: 0 }; Date.now() < end && (tells.size === 0 || steps.length < 12); toward.at += 1) {
    // A walk is too quiet for it to hear, so the player runs up and down before it; after its first attack the player walks off, and it must come after.
    const [foe] = near(), away = foe !== undefined && foe.x > guest.place().x ? 'left' : 'right', far = foe === undefined ? 0 : Math.abs(foe.x - guest.place().x) / TILE_SIZE_FIXED;
    if (tells.size === 0) void guest.hold(toward.at % 2 === 0 ? 'right' : 'left', 12, 'run'); else if (far < 4) void guest.hold(away, 12, 'walk');
    for (let look = 0; look < 14; look += 1) {
      for (const npc of near()) {
        const old = was.get(npc.id);
        if (old !== undefined && npc.authorityTick > old.tick) {
          // The rush of an attack is part of the attack; what counts here is how it comes nearer.
          const way = Math.max(Math.abs(npc.x - old.x), Math.abs(npc.y - old.y)), list = npc.wanderDirection === 'alert' ? steps : others.get(npc.wanderDirection) ?? [];
          if (npc.authorityTick === old.tick + 1n && npc.moving) { list.push(way); if (list !== steps) others.set(npc.wanderDirection, list); }
        }
        was.set(npc.id, { x: npc.x, y: npc.y, tick: npc.authorityTick });
      }
      for (const attack of guest.db.enemyAttack.iter()) tells.add(attack.tellTicks);
      await sleep(16);
    }
  }
  assert(steps.length > 0 && tells.size > 0, `Expected a chase and an attack: ${JSON.stringify({ steps: steps.length, others: [...others], tells: [...tells], near: near().map(({ kind, wanderDirection }) => [kind, wanderDirection]) })}`);
  console.log('Steps while it does something else:', Object.fromEntries([...others].map(([what, list]) => [what, [...new Set(list)].sort((a, b) => a - b).join(' ')])));
  const middle = steps.sort((a, b) => a - b)[Math.floor(steps.length / 2)]!, planned = besideWalkers(pace, share) * 16 / 1_000, walk = pace.walk * 16 * SIM_STEPS_PER_AUTHORITY_TICK / 1_000;
  console.log(`PASS ${enemyId} comes after the player with ${middle} parts a tick (planned ${round(planned)}, ${round(planned / walk * 100)} % of a walk, before ${round(share / SIM_STEPS_PER_AUTHORITY_TICK / 10)} %), and warns ${[...tells].join(' or ')} ticks (before ${[...new Set(plain)].join(' or ')})`);
  assert(Math.abs(middle - planned) <= 1.5, 'The enemy must keep its share of a walk');
  assert([...tells].every(tell => plain.some(ticks => warningTicks(pace, ticks) === tell)), `Expected warnings longer than ${plain.join(', ')} ticks`);
}

async function main(): Promise<void> {
  await owner.join(); await guest.join(); await subscribeChunkInputs(owner.world);
  await publishFixtureMap(owner.world, readFileSync(mapPath, 'utf8').trim(), 0, `${process.cwd()}/fixture`);
  await owner.reducers.setChunkAuthority({ mode: 'on' });
  const made = await loadMaterialized(`${process.cwd()}/fixture/chunks`), blobs = new Map(made.blobs.map(({ contentHash, bytes }) => [contentHash, bytes]));
  const island = assembleChunkLiveIslandRuntime(made.manifest, hash => blobs.get(hash), registry); assert(island.complete);
  const land = composeChunkIslandCollision(island, 'ground');
  // A meadow with room, not far from the farm.
  let meadow: readonly [number, number] | undefined;
  for (let away = 3; away < 90 && meadow === undefined; away += 3) for (let angle = 0; angle < 6.28 && meadow === undefined; angle += .3) {
    const tile = [Math.round(382 + Math.cos(angle) * away), Math.round(379 + Math.sin(angle) * away)] as const, at = { x: (tile[0] + .5) * TILE_SIZE_FIXED, y: (tile[1] + .5) * TILE_SIZE_FIXED };
    const free = WAYS.slice(0, 2).every(way => { const end = predict(at, way, 170, 2_100, land).position; return Math.abs(end.x - at.x) > 21 * TILE_SIZE_FIXED && end.y === at.y; });
    if (free) meadow = tile;
  }
  assert(meadow, 'Expected a free meadow'); console.log('The meadow is at', meadow);
  await bring(...meadow);
  await leg('a walk', 'walk', footPermille(pace, { running: null, low: false }), land);
  // The map does not know the loose stones and trees of the world. Near the meadow there are none.
  await bring(...meadow);
  await leg('a run', 'run', footPermille(pace, { running: run, low: false }), land);
  await leg('a low walk', 'low', footPermille(pace, { running: null, low: true }), land);
  await learn('combat', ['archery_basics', 'critical_eye', 'hunters_stride']); await learn('combat', ['battle_conditioning', 'soft_step']);
  await bring(...meadow);
  const skillPermille = 3 * HUNTERS_STRIDE_PERCENT * 10;
  await leg("a walk with Hunter's Stride", 'walk', footPermille(pace, { running: null, low: false, skillPermille }), land);
  await leg('a low walk with Soft Step', 'low', footPermille(pace, { running: null, low: true, skillPermille, softStep: 3 }), land);

  // Nobody rides without having learnt to handle a horse; and this horse must stand where there is room to ride.
  await learn('farming', ['animal_bond', 'stable_hand'], 1);
  const horses = () => [...guest.db.worldNpc.iter()].filter(({ kind, spaceId }) => kind === 'horse' && spaceId === TOPSIDE_SPACE_ID);
  const roomy = horses().find(at => freeWay(at, 150, mountedPermille(pace, 'horse', horsePermille(3)), land)); assert(roomy, `Expected a horse with room among ${horses().length}`);
  for (const [name, skill] of [['a horse', 0], ['a horse with Horsemanship', 3]] as const) {
    if (skill > 0) await learn('explorer', ['trailblazer', 'surefooted', 'steeplechase', 'horsemanship']);
    if (skill === 0) {
      const horse = guest.db.worldNpc.id.find(roomy.id)!; await bring(Math.floor(horse.x / TILE_SIZE_FIXED), Math.floor(horse.y / TILE_SIZE_FIXED) + 1);
      await guest.reducers.interactHorse({ horseId: roomy.id }); await until('the saddle', () => guest.db.worldNpc.id.find(roomy.id)?.rider?.toHexString() === guest.world.identityHex); await sleep(300);
    }
    await leg(name, 'walk', mountedPermille(pace, 'horse', horsePermille(skill)), land, 60);
  }
  await guest.reducers.interactHorse({ horseId: roomy.id }); await sleep(300);
  await chased('cinder_south_basalt', 'ember_cowling');
  console.log('PASS the whole pace trial');
}
try { await main(); } finally { guest.leave(); owner.leave(); }
process.exit(0);
