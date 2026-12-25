/** Casts the charms against a real local server: bash scripts/magic-connected-run.sh --charms */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION, MAIN_HAND_INVENTORY_SLOT, TILE_SIZE_FIXED as T } from '@orchard/sim';
import { tables } from '@orchard/world-bindings';
import { connectWorld, withTimeout, type WorldConnection } from './chunk-authority-live-rows.js';

const port = Number(process.argv[2]);
assert(Number.isInteger(port) && port > 3000 && port <= 65535);
const target = { host: `http://127.0.0.1:${port}`, database: `orchard-magic-${port}` }, clients = new Set<WorldConnection>();
async function join(index: number): Promise<WorldConnection> {
  const user = JSON.parse(readFileSync(`identity-${index}.json`, 'utf8')) as { token: string }, world = await connectWorld(target, user.token);
  clients.add(world);
  await world.connection.reducers.acknowledgeInventoryProtocol({ version: CONTAINER_CELL_INVENTORY_PROTOCOL_VERSION });
  await world.connection.reducers.heartbeat({ active: true });
  await withTimeout('subscribe', new Promise<void>((resolve, reject) => {
    world.connection.subscriptionBuilder().onApplied(() => resolve()).onError(() => reject(Error('subscription failed'))).subscribe([
      tables.magicCast, tables.spellState, tables.worldClock, tables.worldNpc, tables.worldItem, tables.ownEffects, tables.ownStats, tables.ownSpells, tables.ownPlayerSkillTracks,
    ]);
  }), 15_000);
  return world;
}
async function until<Found>(label: string, find: () => Found | undefined | null | false, seconds = 12): Promise<Found> {
  for (let i = 0; i < seconds * 20; i += 1) { const found = find(); if (found) return found; await sleep(50); }
  throw Error(`${label} did not happen`);
}

// A world without a sign of life for thirty seconds goes to sleep, and then no spell moves on.
const alive = setInterval(() => { for (const client of clients) client.connection.reducers.heartbeat({ active: true }).catch(() => undefined); }, 5_000);

try {
  let caster = await join(0);
  const viewer = await join(1), db = viewer.connection.db;
  const clock = () => caster.connection.db.worldClock.id.find(0)!.authorityTick;
  const own = () => [...caster.connection.db.ownStats.iter()][0]!;
  const send = async (spell: string, x = 0, y = 0, npc = 0n) => {
    const before = clock(); await until('the next tick', () => clock() > before + 1n);
    await caster.connection.reducers.castSpellAt({ spell, subject: '', x: Math.round(x), y: Math.round(y), target: npc, observed: clock() });
  };
  const again = async () => { caster.connection.disconnect(); clients.delete(caster); await sleep(300); caster = await join(0); await caster.connection.reducers.selectHotbar({ slot: MAIN_HAND_INVENTORY_SLOT }); };
  const state = (kind: string) => [...db.spellState.iter()].find(row => row.kind === kind);
  const castOf = (spell: string) => [...db.magicCast.iter()].filter(row => row.spell === spell).sort((a, b) => Number(b.id - a.id))[0];
  /** Casts it until it is let go: a blow in between breaks it off, and then it costs nothing. */
  const cast = async (spell: string, x: number, y: number, npc = 0n) => {
    for (let round = 0; round < 6; round += 1) {
      // The hands are free again a moment after the spell before.
      for (let wait = 0; ; wait += 1) {
        try { await send(spell, x, y, npc); break; }
        catch (error) { if (wait === 40 || !String(error).includes('Stand still with hands free')) throw error; await sleep(250); }
      }
      const begun = await until(`${spell} begins`, () => castOf(spell)), started = begun.start;
      for (;;) { const row = castOf(spell); if (!row) break; if (row.release > 0n) { console.log(`  ${spell}: gathered for ${row.release - started} ticks`); return row; } await sleep(40); }
    }
    throw Error(`${spell} was broken off six times`);
  };

  for (let slot = 0; slot < 7; slot += 1) { await caster.connection.reducers.selectHotbar({ slot }); await send('learn'); }
  await until('fourteen learned spells', () => [...caster.connection.db.ownSpells.iter()].filter(row => row.learned).length === 14);
  console.log('PASS seven books teach fourteen spells');

  await again();
  const x = 410.5 * T, y = 410.5 * T;
  await cast('warm_breeze', x, y); await until('the warmth', () => [...caster.connection.db.ownEffects.iter()].some(row => row.effectKind.includes('warm_breeze')));
  await cast('fair_wind', x, y); await until('the wind', () => [...caster.connection.db.ownEffects.iter()].some(row => row.effectKind.includes('fair_wind')));
  console.log('PASS Warm Breeze and Fair Wind give their effects');
  await cast('hanging_lantern', x + 3 * T, y); assert(castOf('hanging_lantern')!.expires - castOf('hanging_lantern')!.impact >= 6000n);
  const wood = [...db.worldItem.iter()].find(row => row.itemKind === 'wood')!, far = Math.hypot(wood.x - x, wood.y - y);
  await cast('lift', wood.x, wood.y);
  await until('the wood at the feet', () => { const row = db.worldItem.id.find(wood.id); return row && Math.hypot(row.x - x, row.y - y) < T; });
  assert(far > 2 * T); assert.equal(db.worldItem.id.find(wood.id)!.quantity, wood.quantity);
  console.log('PASS Lifting Hand brings the wood, all of it; the lantern hangs for five minutes');
  await again();
  await cast('arrow_shell', x, y); await until('the dome', () => state('shelled'));
  await cast('mist_veil', x, y); await until('the mist', () => state('veiled'));
  await cast('stone_skin', x, y); assert.equal((await until('the stone skin', () => state('stoneskin'))).amount, 40);
  await again();
  await cast('mirror', x, y); assert.equal((await until('the mirror', () => state('mirrored'))).amount, 2);
  const health = own().healthCenti; await cast('chain_of_light', x, y); await until('the healing', () => own().healthCenti >= health + 1500);
  await assert.rejects(send('root_bridge', x + 4 * T, y)); console.log('PASS dome, mist, stone skin, mirror and healing stand on the server; no bridge where there is no water');
  await again();
  const spirit = await cast('spirit_friend', x, y); assert.equal(spirit.expires - spirit.impact, 600n);

  // To the camp: one point spent places the caster there at the next login.
  await caster.connection.reducers.purchaseSkillNode({ nodeId: 'magic_wisp_mastery' }); await again();
  const camp = { x: 675.5 * T, y: 203.5 * T };
  const near = () => [...db.worldNpc.iter()].filter(row => row.health > 0 && Math.hypot(row.x - camp.x, row.y - camp.y) < 5 * T).sort((a, b) => Number(a.id - b.id))[0];
  await until('an enemy near the camp', near, 40);
  try { await until('a bite of the spirit', () => (castOf('spirit_friend')?.cells ?? 0) > 0, 45); }
  catch (error) {
    const row = castOf('spirit_friend'), enemy = near(), tile = (at?: { x: number; y: number }) => at && [at.x / T, at.y / T];
    console.log({ tick: clock(), spirit: row && { expires: row.expires, at: tile({ x: row.aimX, y: row.aimY }), target: row.target }, enemy: enemy && { id: enemy.id, kind: enemy.kind, at: tile(enemy) } });
    throw error;
  }
  console.log('PASS the spirit finds an enemy by itself and bites');
  await again();
  const one = await until('an enemy near', near, 20); await cast('calm', one.x, one.y, one.id); await until('a calm enemy', () => state('calmed'));
  const before = new Map([...db.worldNpc.iter()].map(row => [row.id, row.health]));
  const hurt = () => [...before].some(([id, old]) => old > 0 && (db.worldNpc.id.find(id)?.health ?? 0) < old);
  await cast('quake', camp.x, camp.y); await until('the blow of the quake', hurt);
  console.log('PASS Calm holds an enemy and Quake strikes'); await again();
  const other = await until('an enemy near', near, 60); before.clear(); for (const row of db.worldNpc.iter()) before.set(row.id, row.health);
  const stars = await cast('starfall', other.x, other.y, other.id); await until('the stars', hurt); await until('seven stars', () => castOf('starfall')?.id !== stars.id || stars.expires <= clock());
  console.log('PASS Starfall strikes');
} finally {
  clearInterval(alive);
  for (const client of clients) client.connection.disconnect();
}
