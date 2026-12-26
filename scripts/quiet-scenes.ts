import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { authorityDayProgress, bootstrapContentRegistry, clockMinutesAtDayProgress, TICKS_PER_DAY, townLawOf } from '../packages/sim/src/index.js';
import type { Stage, Traveller } from './travel-connected.js';

/** The quiet tools in the disposable world of scripts/travel-world.sh, played by keys like a person. `TRAVEL_MAP` has to name a map with the camps and the town. */
const TILE = 256, CHUNK = 16, tag = Date.now().toString(36).slice(-4), registry = bootstrapContentRegistry(), law = townLawOf(registry)!;
const [EAST = '', WEST = ''] = law.guards.map(({ npc }) => registry.npcs.get(npc)!.runtimeId);
/** `QUIET_FROM=0,6`: blow from so many tiles beside and below them, else from behind. */
const FROM = process.env['QUIET_FROM']?.split(',').map(Number);
const HOURS = (process.env['QUIET_HOURS'] ?? '12,23').split(',').map(Number);
interface Somebody { readonly id: string; readonly name: string; readonly x: number; readonly y: number; readonly facing: string; readonly doing: string; readonly health: number; readonly foe: boolean }
interface Seen { readonly x: number; readonly y: number; readonly low: boolean; readonly doing: string; readonly shots: number; readonly bell: string; readonly states: string[]; readonly people: Somebody[] }
const LOOK = `(() => { const o = window.__orchardOverworld, s = o.snapshot(), p = s.players.find(row => row.identity.toHexString() === s.identityHex), foes = new Set([...s.outdoorEnemyProfiles].map(row => row.npcId));
  return { x: p.x / ${TILE}, y: p.y / ${TILE}, low: p.low, doing: p.actionKind, shots: o.nearDarts().length, bell: String(s.worldSpeech.find(row => row.kind === 'bell')?.id ?? ''), states: [...(s.spellStates ?? [])].map(row => row.subject + ' ' + row.kind),
    people: [...s.npcs].map(row => row[1] ?? row).filter(n => n.spaceId === p.spaceId && n.health > 0 && n.displayName).map(n => ({ id: String(n.id), name: n.displayName, x: n.x / ${TILE}, y: n.y / ${TILE}, facing: n.facing, doing: n.wanderDirection, health: n.health, foe: foes.has(n.id) })) }; })()`;
const look = async (who: Traveller): Promise<Seen> => await who.page.evaluate(LOOK) as Seen;
const WAY = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as Readonly<Record<string, readonly [number, number]>>;
const say = (words: unknown): void => { console.log(JSON.stringify(words)); };
/** Rows of the disposable world, changed by whoever published it. */
async function sql(words: string): Promise<void> {
  const given = (name: string): string => process.argv[process.argv.indexOf(name) + 1]!;
  await promisify(execFile)('spacetime', ['sql', given('--database'), '--no-config', '--server', given('--host'), words]);
}
const place = (id: string, tileX: number, tileY: number): Promise<void> => sql(`UPDATE world_npc SET x = ${(tileX + .5) * TILE}, y = ${(tileY + .5) * TILE}, chunk_x = ${Math.floor(tileX / CHUNK)}, chunk_y = ${Math.floor(tileY / CHUNK)}, space_id = 0 WHERE id = ${id}`);
/** The hour of the world, for everybody. */
async function hour(stage: Stage, wanted: number): Promise<void> {
  const tick = Array.from({ length: 96 }, (_, part) => BigInt(TICKS_PER_DAY) * 10n + BigInt(Math.floor(TICKS_PER_DAY * part / 96))).find(at => Math.floor(clockMinutesAtDayProgress(authorityDayProgress(at)) / 60) === wanted)!;
  await stage.owner.world.connection.reducers.setWorldTime({ calendarTick: tick }); await stage.sleep(1500);
}
async function low(who: Traveller): Promise<void> { for (let press = 0; press < 5 && !(await look(who)).low; press += 1) { await who.key('KeyT'); await who.settle(700); } }
async function hold(who: Traveller, item: string, ...bag: readonly (readonly [string, number])[]): Promise<void> {
  await who.lever('hotbar', item, 1, 0); for (const [index, [kind, count]] of bag.entries()) await who.lever('bag', kind, count, index); await who.settle(300); await who.key('Digit1'); await who.settle(400);
}
const own = (seen: Seen, id: string): Somebody | undefined => seen.people.find(one => one.id === id);
/** Behind somebody, so many tiles, or on the tile beside it where that one is not free. */
async function behind(who: Traveller, one: Somebody, tiles: number): Promise<void> {
  const [x, y] = WAY[one.facing] ?? [0, 1]; let refused: unknown;
  for (const aside of [0, 1, -1]) try { await who.to(Math.floor(one.x - x * tiles + y * aside), Math.floor(one.y - y * tiles + x * x * aside)); return; } catch (error) { refused = error; }
  throw refused;
}
async function until(who: Traveller, ms: number, good: (seen: Seen) => boolean): Promise<Seen | null> { for (const end = Date.now() + ms; Date.now() < end;) { const seen = await look(who); if (good(seen)) return seen; await who.settle(80); } return null; }

/** Everything the page draws for so long, as pictures `<name>-000.png` and on in `QUIET_FILM`: a dart is too fast for single pictures. */
async function film(who: Traveller, name: string, ms: number): Promise<number> {
  const folder = process.env['QUIET_FILM']; if (folder === undefined) return 0;
  const shots = await who.page.evaluate(`(async () => { const from = document.querySelector('#game'), kept = [], end = performance.now() + ${ms}; let last = 0;
    while (performance.now() < end) { const now = await new Promise(requestAnimationFrame); if (now - last < 45) continue; last = now; const copy = new OffscreenCanvas(from.width, from.height); copy.getContext('2d').drawImage(from, 0, 0); kept.push(copy); }
    const words = []; for (const one of kept) { const bytes = new Uint8Array(await (await one.convertToBlob()).arrayBuffer()); let text = ''; for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192)); words.push(btoa(text)); } return words; })()`) as string[];
  await mkdir(folder, { recursive: true }); for (const [nth, shot] of shots.entries()) await writeFile(join(folder, `${name}-${String(nth).padStart(3, '0')}.png`), Buffer.from(shot, 'base64')); return shots.length;
}

/** Presses E until it has done something, twice at most: as somebody does who sees nothing happen. */
async function press(who: Traveller, good: (seen: Seen) => boolean): Promise<boolean> { for (let nth = 0; nth < 2; nth += 1) { await who.key('KeyE'); if (await until(who, 700, good) !== null) return true; } return false; }

export const QUIET_SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = {
  /** A camp: a sleep dart from afar, the sleeper dragged away, and a friend who finds them. */
  async quietcamp(stage) {
    const who = await stage.join(`Kim${tag}`); await who.look(3);
    for (const at of HOURS) {
      // With `QUIET_LIGHT` only this screen has that hour, and others may play at another one.
      if (process.env['QUIET_LIGHT'] === 'own') await who.light(at); else await hour(stage, at); await who.to(505, 478); await who.settled(); await low(who); await hold(who, 'blowpipe', ['dart_sleep', 9], ['dart_poison', 9]); const first = await look(who); say({ at, camp: first.people.filter(({ foe }) => foe) });
      await who.shot(`camp-${at}-0-before`);
      for (const one of first.people.filter(({ foe, name }) => foe && (process.env['QUIET_WHOM'] ?? 'Archer|Smoker|Swordhand|Spearhand').split('|').some(part => name.includes(part)))) {
        const now = own(await look(who), one.id); if (now === undefined) continue;
        await (FROM === undefined ? behind(who, now, 5) : who.to(Math.floor(now.x) + FROM[0]!, Math.floor(now.y) + FROM[1]!)).catch(error => say(String(error))); await low(who); const begun = await press(who, seen => seen.doing === 'quiet_pipe'); say({ to: now.name, begun }); if (!begun) { await who.shot(`camp-${at}-refused`); continue; }
        const shot = film(who, `dart-${at}`, 3000);
        let flew = false;
        for (const start = Date.now(); Date.now() - start < 9000;) { const seen = await look(who); if (seen.shots > 0 && !flew) { flew = true; await who.shot(`camp-${at}-1-flight`); } if (own(seen, one.id)?.doing === 'asleep') break; await stage.sleep(20); }
        say({ pictures: await shot }); await stage.sleep(400); const after = own(await look(who), one.id); say({ at, target: after, flew, who: { ...(await look(who)), people: 0 } }); await who.shot(`camp-${at}-2-asleep`); if (after?.doing !== 'asleep') continue;
        if (process.env['QUIET_FRIEND'] === 'yes') {
          // A camp mate comes into view. Leave noticing, approaching and waking to the camp itself.
          const friend = first.people.find(other => other.foe && other.id !== one.id && Math.hypot(other.x - after.x, other.y - after.y) < 9);
          if (!friend) throw new Error('no friend in camp');
          const x = Math.floor(after.x), y = Math.floor(after.y);
          await place(friend.id, x + 2, y);
          await sql(`UPDATE world_npc SET facing = 'left', home_x = ${(x + 2.5) * TILE}, home_y = ${(y + .5) * TILE} WHERE id = ${friend.id}`);
          const recording = film(who, 'friend', 4000);
          const woke = await until(who, 15000, seen => own(seen, one.id)?.doing === 'suspicious');
          say({ woke: woke !== null, friend: woke && own(woke, friend.id), pictures: await recording });
          await who.shot('friend-in-camp');
          if (woke === null) throw new Error('the friend did not wake the sleeper');
          return;
        }
        await who.to(Math.floor(after.x), Math.floor(after.y) + 1).catch(error => say(String(error))); say({ holds: await press(who, seen => seen.doing === 'quiet_drag') }); await stage.sleep(500);
        const dragging = film(who, `drag-${at}`, 3000); await who.page.keyboard.down('KeyS'); await stage.sleep(1800); await who.shot(`camp-${at}-3-drag`); await stage.sleep(1500); await who.page.keyboard.up('KeyS'); await dragging; const end = await look(who); say({ dragged: own(end, one.id), from: after, me: { ...end, people: 0 } });
        await who.key('KeyE'); await stage.sleep(400); await who.shot(`camp-${at}-4-let-go`); say({ letGo: (await look(who)).doing });
        if (process.env['QUIET_WAKE'] === 'no') break;
        // Out of their sight, so that only the sleeper is there to be found.
        await who.to(Math.floor(end.x) - 1, Math.floor(end.y) + 7).catch(error => say(String(error))); await low(who); const woke = await until(who, 100_000, seen => own(seen, one.id)?.doing !== 'asleep'); say({ woke: woke === null ? null : own(woke, one.id), friends: woke?.people.filter(({ foe }) => foe).map(({ name, doing }) => `${name} ${doing}`) }); await who.shot(`camp-${at}-5-awake`); break;
      }
    }
  },
  /** A guard of the town is struck down in the evening, and the other one, who begins their round close by, finds them. */
  async quietbell(stage) {
    const who = await stage.join(`Bea${tag}`); await who.look(3); await hour(stage, 21); await hold(who, 'cosh'); await who.to(171, 397); await who.settled(); await low(who); let struck = false;
    const before = (await look(who)).bell;
    // Stop a guard on the green, facing away. A short doubt keeps the patrol here for the two presses.
    const me = await look(who), x = Math.floor(me.x), y = Math.floor(me.y) - 1;
    await sql(`DELETE FROM town_guard WHERE npc_id = ${WEST}`);
    await place(WEST, x, y);
    await sql(`DELETE FROM npc_doubt WHERE npc_id = ${WEST}`);
    const tick = await who.page.evaluate('String(window.__orchardOverworld.snapshot().clock.authorityTick)') as string;
    await sql(`INSERT INTO npc_doubt (npc_id, seen, due_tick, x, y) VALUES (${WEST}, false, ${BigInt(tick) + 300n}, ${(x + .5) * TILE}, ${(y + .5) * TILE})`);
    for (let nth = 0; nth < 3 && !struck; nth += 1) {
      await low(who);
      const away = await until(who, 7000, seen => own(seen, WEST)?.facing === 'up');
      if (away === null) continue;
      const blow = film(who, 'cosh', 2000);
      await who.key('KeyE', 40); await who.settle(150);
      if (own(await look(who), WEST)?.doing === 'asleep') throw new Error('guard struck on the first press');
      await who.shot('bell-0-asked'); await who.key('KeyE', 40);
      struck = await until(who, 1500, now => own(now, WEST)?.doing === 'asleep') !== null;
      await blow;
      if (!struck) { await who.key('Escape'); await stage.sleep(300); }
    }
    if (!struck) throw new Error('guard still standing');
    await who.shot('bell-1-struck');
    const lies = own(await look(who), WEST)!;
    await sql(`DELETE FROM town_guard WHERE npc_id = ${EAST}`);
    await place(EAST, Math.floor(lies.x) + 2, Math.floor(lies.y));
    const recording = film(who, 'bell', 6000);
    const rang = await until(who, 10000, seen => seen.bell !== '' && seen.bell !== before);
    if (rang !== null) await who.shot('bell-2-rang');
    const woke = await until(who, 10000, seen => own(seen, WEST)?.doing !== 'asleep');
    say({ struck, rang: rang !== null, woke: woke !== null, pictures: await recording });
    await who.shot('bell-3-awake');
    if (!rang || !woke) throw new Error('the bell or waking was missed');
  },
  /** The chest in the western wood: picks, oil, a key that goes onto the ring by itself, and the chest opened with it. */
  async quietlocks(stage) {
    const who = await stage.join(`Lox${tag}`), chest = law.locked.find(({ id }) => id === 'wild_west_wood')!, key = chest.key!.slice('item:'.length), lock = async () => JSON.parse(await who.page.evaluate(`JSON.stringify(window.__orchardOverworld.townStatus().lock, (_, value) => typeof value === 'bigint' ? String(value) : value)`));
    await who.look(3); await who.light(14); await who.to(Math.floor(chest.x / 16), Math.floor(chest.y / 16) + 1); await who.settled(); await who.shot('locks-0-chest');
    await hold(who, 'oil_flask', ['fork_pick', 2], ['tension_iron', 1], ['key_ring', 1], ['pick_roll', 1]); await who.shot('locks-1-oil'); await who.key('KeyE'); await stage.sleep(900); say({ oiled: await lock() }); await who.shot('locks-2-oiled');
    await hold(who, 'fork_pick'); await who.key('KeyE'); await stage.sleep(1500); say({ picking: await lock() }); await who.shot('locks-3-picking'); await who.key('Escape'); await stage.sleep(700);
    // Dropped a few steps away and picked up again, as a key that is found.
    await who.to(Math.floor(chest.x / 16), Math.floor(chest.y / 16) + 5); await hold(who, key); await who.page.evaluate('window.__orchardOverworld.dropSelected()'); await stage.sleep(1200); await who.shot('locks-4-dropped'); await who.key('KeyE'); await stage.sleep(1500); await who.shot('locks-4-taken'); await who.key('KeyI'); await stage.sleep(900); await who.shot('locks-5-ring'); await who.key('Escape'); await stage.sleep(600);
    await who.to(Math.floor(chest.x / 16), Math.floor(chest.y / 16) + 1); await who.settled(); await who.shot('locks-6-prompt'); await who.key('KeyE'); await stage.sleep(1200); say({ opened: await lock() }); await who.shot('locks-7-opened');
  },
};
