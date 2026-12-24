import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION,
  MAIN_HAND_INVENTORY_SLOT,
  TILE_SIZE_FIXED,
} from '@orchard/sim';
import { WIDE_RAIN } from '@orchard/sim/pixel-magic';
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
          tables.worldSoil,
          tables.worldCrop,
          tables.worldNpc,
          tables.ownPlayerSkillTracks,
          tables.ownPlayerSkillNodes,
          tables.ownPlayerContainerCells,
          tables.ownSpells,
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
const bar = (world: WorldConnection) =>
  Object.fromEntries([...world.connection.db.ownSpells.iter()].map((r) => [r.spell, r.slot]));
const light = (world: WorldConnection) =>
  [...world.connection.db.magicCast.iter()].find((r) => r.spell === 'wisp' && r.release > 0n);
try {
  let caster = await join(0);
  const viewer = await join(1);
  assert.equal(track(caster).experience, 80n);
  const clock = () => caster.connection.db.worldClock.id.find(0)!.authorityTick;
  const cast = (spell: string, x = 0, y = 0, target = 0n) =>
    caster.connection.reducers.castSpellAt({
      spell,
      subject: '',
      x,
      y,
      target,
      observed: clock(),
    });
  await caster.connection.reducers.selectHotbar({ slot: 0 });
  await cast('learn');
  await until('spells on the bar', () => Object.keys(bar(caster)).length === 3);
  // The starter tools hold slots 1-5; the primer leaves slot 0 free.
  assert.deepEqual(bar(caster), { fire: 0, rain: 6, wisp: 7 });
  await caster.connection.reducers.setSpellSlot({ spell: 'wisp', slot: 0 });
  await until('swapped spells', () => bar(caster).wisp === 0);
  assert.deepEqual(bar(caster), { fire: 7, rain: 6, wisp: 0 });
  await assert.rejects(caster.connection.reducers.setSpellSlot({ spell: 'fire', slot: 999 }));
  await assert.rejects(viewer.connection.reducers.setSpellSlot({ spell: 'fire', slot: 0 }));
  assert.deepEqual(bar(viewer), {});
  console.log('PASS learned spells take free hotbar slots, swap, and refuse a bad slot or an unlearned spell');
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
  assert.deepEqual(bar(caster), { fire: 7, rain: 6, wisp: 0 });
  console.log('PASS reconnect retains XP, spent point, mastery, light and the hotbar layout');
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
  const observer = viewer.connection.db;
  const crops = [...observer.worldCrop.iter()]
    .filter((r) => r.owner.toHexString() === caster.identityHex)
    .sort((a, b) => a.tileX - b.tileX);
  assert.equal(crops.length, 2);
  const [inner, outer] = [crops[0]!, crops[1]!];
  assert.equal(outer.tileX - inner.tileX, 2);
  const watered = (id: typeof inner.id) => observer.worldSoil.id.find(id)?.watered;
  assert.equal(watered(inner.id), false);
  assert.equal(watered(outer.id), false);
  for (let rank = 1; rank <= 3; rank++) {
    await caster.connection.reducers.purchaseSkillNode({ nodeId: 'magic_rain_mastery' });
  }
  await until('recovery', () => clock() >= second.release + 5n);
  await cast('rain', (inner.tileX + 0.5) * TILE_SIZE_FIXED, (inner.tileY + 0.5) * TILE_SIZE_FIXED);
  await until(
    'wide rain',
    () => watered(inner.id) === true && watered(outer.id) === true && track(caster).experience === 110n,
  );
  const rain = [...observer.magicCast.iter()].find((row) => row.spell === 'rain')!;
  assert.equal(rain.cells, WIDE_RAIN);
  assert.equal(rain.power, (1 << 12) | (1 << 14));
  console.log('PASS rank 3 Summon Rain waters center and outer ring, grants 10 XP and replicates both cells');

  await caster.connection.reducers.purchaseSkillNode({ nodeId: 'magic_fire_mastery' });
  // With all five points spent, the fixture places the caster near the Ash Shore camp at login.
  caster.connection.disconnect();
  clients.delete(caster);
  caster = await join(0);
  assert.equal(track(caster).spentPoints, 5);
  assert.equal(track(caster).experience, 110n);
  await until('rain recovery', () => clock() >= rain.release + 5n);
  const enemy = [...observer.worldNpc.iter()].find(
    (r) => r.kind === 'slime_small_red' && r.homeX === 676.5 * TILE_SIZE_FIXED,
  );
  assert(enemy, 'Ash Shore slime did not spawn');
  await cast('fire', enemy.x, enemy.y, enemy.id);
  const bolt = () =>
    [...observer.magicCast.iter()].find((row) => row.spell === 'fire' && row.target === enemy.id);
  await until('firebolt impact', () => bolt()?.cells === 1 && track(caster).experience >= 120n);
  assert.equal(bolt()!.power, 1600);
  assert.equal(observer.worldNpc.id.find(enemy.id)!.health, enemy.health - 16);
  assert.equal(track(viewer).experience, 0n);
  assert.equal(wand(caster)?.durability, 116);
  console.log('PASS rank 1 Firebolt deals 16 damage, grants 10 XP and replicates impact and health');
} finally {
  for (const client of clients) client.connection.disconnect();
}
