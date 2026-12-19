import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION, MAIN_HAND_INVENTORY_SLOT } from '@orchard/sim';
import { tables } from '@orchard/world-bindings';
import { connectWorld, withTimeout, type WorldConnection } from './chunk-authority-live-rows.js';

const port = Number(process.argv[2]);
assert(Number.isInteger(port) && port > 3000 && port <= 65535);
const target = {
  host: 'http://127.0.0.1:' + port,
  database: 'orchard-magic-' + port,
};
const clients = new Set<WorldConnection>();

async function join(index: number) {
  const user = JSON.parse(readFileSync('identity-' + index + '.json', 'utf8'));
  const world = await connectWorld(target, user.token);
  clients.add(world);
  assert.equal(world.identityHex, user.identity);
  const { connection } = world;
  await connection.reducers.acknowledgeInventoryProtocol({
    version: CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION,
  });
  await connection.reducers.heartbeat({ active: true });
  await withTimeout(
    'subscribe',
    new Promise<void>((resolve, reject) => {
      connection
        .subscriptionBuilder()
        .onApplied(() => resolve())
        .onError(() => reject(Error('subscription failed')))
        .subscribe([
          tables.magicCast,
          tables.worldClock,
          tables.ownPlayerSkillTracks,
          tables.ownPlayerSkillNodes,
          tables.ownPlayerContainerCells,
        ]);
    }),
    15000,
  );
  return world;
}

async function until(label: string, ready: () => boolean) {
  for (let i = 0; i < 200; i++) {
    if (ready()) return;
    await sleep(50);
  }
  throw Error(label);
}
const nodeId = 'magic_wisp_mastery';
function track(world: WorldConnection) {
  const rows = [...world.connection.db.ownPlayerSkillTracks.iter()].filter((r) => r.track === 'magic');
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.identity.toHexString(), world.identityHex);
  return rows[0]!;
}
const mastery = (world: WorldConnection) =>
  [...world.connection.db.ownPlayerSkillNodes.iter()].find((r) => r.nodeId === nodeId);
const wand = (world: WorldConnection) =>
  [...world.connection.db.ownPlayerContainerCells.iter()].find((r) => r.itemKind === 'ash_wand');
const light = (world: WorldConnection) =>
  [...world.connection.db.magicCast.iter()].find((r) => r.spell === 'wisp' && r.release > 0n);
try {
  let caster = await join(0);
  const viewer = await join(1);
  assert.equal(track(caster).experience, 80n);
  const clock = () => caster.connection.db.worldClock.id.find(0)!.authorityTick;
  const cast = (spell: string) =>
    caster.connection.reducers.castSpell({
      spell,
      x: 0,
      y: 0,
      target: 0n,
      observed: clock(),
    });
  await caster.connection.reducers.selectHotbar({ slot: 0 });
  await cast('learn');
  const before = clock();
  await caster.connection.reducers.selectHotbar({
    slot: MAIN_HAND_INVENTORY_SLOT,
  });
  await until('clock', () => clock() > before + 1n);
  await cast('wisp');
  await until('first wisp', () => !!light(viewer) && track(caster).experience === 100n);
  const first = light(viewer)!;
  assert.equal(first.owner.toHexString(), caster.identityHex);
  assert.equal(first.expires - first.impact, 200n);
  assert.equal(wand(caster)?.durability, 119);
  console.log('PASS first Wisp Light grants 20 XP and lasts 200 ticks');
  await caster.connection.reducers.purchaseSkillNode({ nodeId });
  await until('purchase', () => mastery(caster)?.rank === 1);
  caster.connection.disconnect();
  clients.delete(caster);
  caster = await join(0);
  assert.equal(track(caster).experience, 100n);
  assert.equal(track(caster).spentPoints, 1);
  assert.equal(mastery(caster)?.rank, 1);
  assert.equal(light(caster)?.id, first.id);
  console.log('PASS reconnect retains XP, spent point, mastery and light');
  await until('cooldown', () => clock() >= first.release + 40n);
  await cast('wisp');
  await until(
    'trained wisp',
    () => !!light(viewer) && light(viewer)!.id !== first.id && wand(caster)?.durability === 118,
  );
  const second = light(viewer)!;
  assert.equal(second.expires - second.impact, 400n);
  assert.equal(track(caster).experience, 100n);
  assert.equal(track(viewer).experience, 0n);
  assert.equal(mastery(viewer), undefined);
  console.log('PASS observer sees 400 ticks, private progression stays separate, no repeat XP');
} finally {
  for (const client of clients) client.connection.disconnect();
}
