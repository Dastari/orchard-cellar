import { touchControlLayout } from '../../packages/ui/src/touch-control-layout.js';
import { cp, mkdir, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { questSeals, sealQuest } from '../../packages/sim/src/content/quest-letters.js';
import { readQuestFolder } from '../quest-letters.js';
import { shoreRoads } from './shore-roads.js';
import { shoreTrial } from './shore-trial.js';
import { AUTHORITY_TICKS_PER_DAY, bootstrapContentRegistry, dayProgressAtClockTime } from '../../packages/sim/src/index.js';
import type { WorldChunkManifest } from '../../packages/sim/src/world-chunk.js';
import type { Stage, Traveller } from '../travel-connected.js';

/** The real client on a land beside the island, in the disposable world of `large-lands/look.sh`. */
const tag = Date.now().toString(36).slice(-4), folder = (): string => { const own = process.env['LAND_FOLDER']; if (own === undefined) throw new Error('LAND_FOLDER names the folder of the land'); return own; };
const SPACE = 'space:northern_lands';
const revisionOf = (stage: Stage): number => [...stage.owner.db.worldChunkShadow.iter()].find((row) => row.spaceId === 1n)?.revision ?? 0;

async function stands(stage: Stage, who: Traveller, x: number, y: number): Promise<void> {
  await who.lever('space', SPACE, x, y); await stage.sleep(1500); await who.until('on-the-land', `window.__orchardOverworld.connectionStatus().presentation === 'playing' && (document.querySelector('#loading-screen')?.hidden ?? true)`, 60_000); await stage.sleep(4000);
}

export const LAND_SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = {
  /** A new browser with the phone viewport. Time to a playable camp, then
   * the first tile change the server confirms. Repeat from the same spot with a warm view. */
  async 'shore-phone'(stage) {
    const control = process.env['LAND_PHONE_QUAY'] === '1';
    const [x, y] = control ? [659, 975] as const : [644, 891] as const;
    const visitor = await stage.join('Kit' + tag, 'phone');
    const page = visitor.page, { width, height } = page.viewportSize();
    const stick = touchControlLayout(width, height).joystickCenter;
    const cdp = await page.context().newCDPSession(page);
    const start = Date.now();
    await visitor.lever('space', SPACE, x, y);
    await visitor.until('phone-camp', `(() => {
      const game = window.__orchardOverworld, s = game.snapshot();
      return s.players.some(p => p.identity.toHexString() === s.identityHex && Number(p.spaceId) === 1)
        && game.diagnostics().chunks.runtime.servingRevision?.startsWith('1:') && game.diagnostics().chunks.readiness?.ready && game.connectionStatus().presentation === 'playing'
        && document.querySelector('#loading-screen')?.hidden;
    })()`, 60_000);
    const arrivalMs = Date.now() - start;
    const firstTile = async () => {
      const from = visitor.at()!, began = Date.now();
      await cdp.send('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:[{...stick,id:1}]});
      await cdp.send('Input.dispatchTouchEvent', {type:'touchMove',touchPoints:[{x:stick.x + 30,y:stick.y,id:1}]});
      try {
        while (Date.now() - began < 10_000) {
          if (visitor.at()!.tileX > from.tileX) return Date.now() - began;
          await stage.sleep(10);
        }
        throw Error('No step at the camp');
      } finally {
        await cdp.send('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
      }
    };
    const firstMs = await firstTile();
    await stage.sleep(900);
    await visitor.lever('space', SPACE, x, y);
    await stage.sleep(1200);
    if (visitor.at()?.tileX !== x) throw Error('No return to the camp');
    const warmMs = await firstTile();
    const held = await visitor.page.evaluate('window.__orchardOverworld.diagnostics().chunks.runtime.residentBytes');
    console.log(control ? 'Quay phone' : 'Camp phone', { arrivalMs, firstMs, warmMs, held });
  },
  async 'shore-bedroom'(stage) {
    const visitor = await stage.join('Cam' + tag);
    const calendarTick = BigInt(Math.round((3 + dayProgressAtClockTime(22.25)) * AUTHORITY_TICKS_PER_DAY));
    await stage.owner.world.connection.reducers.setWorldTime({ calendarTick });
    await stage.sleep(12000);
    await visitor.lever('space', 'space:shore_mill', 8, 9);
    await visitor.look(3);
    await visitor.light(22);
    await visitor.until('sisters-in-bed', '[...window.__orchardOverworld.snapshot().npcs.values()].filter(p=>Number(p.spaceId)===65463 && p.wanderDirection==="sleep").length===2', 30000);
    await stage.sleep(1500);
    await visitor.shot('bedroom-22');
  },
  'shore-trial': shoreTrial,
  'shore-roads': shoreRoads,
  /** Run on both sides of land-publish. Count all fetched squares from a fresh
   * browser through arrival, then leave one islander in play for the tick log. */
  async 'land-willow'(stage) {
    const loads: Promise<number>[] = [];
    // Terrain pictures use /world/0/ even for other lands. Check their
    // hashes as well as the address of each square on this private island.
    const pictures = new Set((await readdir(join(folder(), 'pictures'))).map(file => file.replace(/\.png$/u, '.bin')));
    let north = 0;
    const player = await stage.join(`Will${tag}`, 'desktop', undefined, async page => {
      page.on('response', (response: { url(): string; body(): Promise<Uint8Array> }) => {
        const path = new URL(response.url()).pathname;
        if (!path.startsWith('/world/') || !path.endsWith('.bin')) return;
        if (path.startsWith('/world/1/') || pictures.has(path.slice(path.lastIndexOf('/') + 1))) north++;
        loads.push(response.body().then(bytes => bytes.byteLength, () => -1));
      });
    });
    const start = Date.now();
    await player.to(170, 393);
    await player.settled();
    const elapsed = Date.now() - start;
    await stage.sleep(3000);
    const sizes = await Promise.all(loads);
    const held = await player.page.evaluate(`(async () => {
      const game = window.__orchardOverworld, { readyChunks, residentBytes } = game.diagnostics().chunks.runtime;
      const northernPeople = [...game.snapshot().npcs.values()].filter(npc => Number(npc.spaceId) === 1).length;
      const database = await new Promise((resolve, reject) => {
        const request = indexedDB.open('orchard-world-chunks-v2');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const rows = await new Promise((resolve, reject) => {
        const request = database.transaction('meta').objectStore('meta').getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      database.close();
      return { readyChunks, residentBytes, northernPeople, northernCache: rows.filter(row => row.spaceId === 1).length };
    })()`) as { readyChunks: number; residentBytes: number; northernPeople: number; northernCache: number };
    if (held.northernPeople || held.northernCache) throw new Error(`Northern data on the island: ${JSON.stringify(held)}`);
    if (north || !sizes.length || sizes.includes(-1) || player.at()?.spaceId !== 0) throw new Error(`Incomplete island load or northern requests: ${north}`);
    console.log('WILLOW', JSON.stringify({ ...held, elapsed, files: sizes.length, bytes: sizes.reduce((sum, size) => sum + size, 0), north }));
    if (process.env['LAND_LOAD_ONLY'] !== '1') {
      console.log('TICK_START', Date.now());
      await stage.sleep(150_000);
      console.log('TICK_END', Date.now());
    }
    // Offline characters still occupy their tile. Leave the same arrival
    // point free for a second fresh browser in this disposable world.
    for (const dx of [2, -2, 3, -3, 4, -4]) {
      const refusal = await stage.owner.teleport(player.identity, 170 + dx, 393);
      if (refusal === null) return;
      if (refusal !== 'admin_position_blocked') throw new Error(refusal);
    }
    throw new Error('No free tile beside the Willowharbour arrival');
  },
  /** Hands in the chunks of the land and publishes them; its painted pictures go where the client looks for them. */
  async 'land-publish'(stage) {
    const registry = bootstrapContentRegistry();
    const letters = process.env['LAND_LETTERS'];
    const staged = [...registry.quests.values()].filter(q => q.giver.startsWith('npc:shore_'));
    if (staged.length) {
      if (!letters) throw Error('LAND_LETTERS must name the private shore quest folder');
      const privateQuests = await readQuestFolder(letters);
      const rows = staged.map(q => {
        const written = privateQuests.find(other => other.id === q.id);
        if (!written || !questSeals(q).includes(sealQuest(written)!.letters.seal)) throw Error('shore letters do not match');
        return { kind: 'quest', json: JSON.stringify(written) };
      });
      await stage.keepLetters(JSON.stringify(rows));
    }
    const from = folder(), manifestJson = await readFile(join(from, 'manifest.json'), 'utf8'), manifest = JSON.parse(manifestJson) as WorldChunkManifest, { reducers, procedures } = stage.owner.world.connection, own = join(stage.chunkDir, String(manifest.spaceId)); await mkdir(own, { recursive: true });
    for (let at = 0; at < manifest.chunks.length; at += 8) await Promise.all(manifest.chunks.slice(at, at + 8).map(async ({ contentHash }) => { const file = join(from, `${contentHash}.bin`); await reducers.stageWorldChunkBlob({ bytes: new Uint8Array(await readFile(file)) }); await cp(file, join(own, `${contentHash}.bin`)); }));
    const pictures = join(from, 'pictures'), painted = (await readdir(pictures).catch(() => [])).filter((name) => /^[0-9a-f]{64}\.png$/u.test(name));
    for (let at = 0; at < painted.length; at += 32) await reducers.stageTerrainPictures({ pictures: await Promise.all(painted.slice(at, at + 32).map(async (name) => new Uint8Array(await readFile(join(pictures, name))))) });
    // A correction to the residents can postdate the island's shadow.
    const head = [...stage.owner.db.contentHead.iter()].find(row => row.packId === 'live');
    const contentHash = head?.contentHash ?? registry.contentHash;
    const began = Date.now();
    await procedures.publishLandChunks({ manifestJson, contentHash, expectedRevision: revisionOf(stage) }); console.log(`published in ${Date.now() - began} ms`);
    for (const name of painted) for (const place of ['0', '1']) await cp(join(pictures, name), join(stage.chunkDir, place, name.replace('.png', '.bin')));
  },
  /** Pictures of places at hours of the day. */
  async 'land-look'(stage) {
    const eve = await stage.join(`Eve${tag}`), hours = (process.env['LAND_HOURS'] ?? '12 19').split(' ').map(Number);
    for (const place of (process.env['LAND_PLACES'] ?? '').split(' ')) {
      const [name = '', x = '0', y = '0', zoom = '2'] = place.split(','); await stands(stage, eve, Number(x), Number(y)); await eve.look(Number(zoom)); await stage.sleep(5000);
      for (const hour of hours) {
        // Lamps and windows follow the calendar, even when the sky is previewed.
        const calendarTick = BigInt(Math.round((3 + dayProgressAtClockTime(hour)) * AUTHORITY_TICKS_PER_DAY));
        await stage.owner.world.connection.reducers.setWorldTime({ calendarTick });
        await eve.light(hour); await stage.sleep(5500);
        await eve.shot(`${name}-${hour}`);
      }
    }
  },
  /** Walks a way with the keys of a player: `LAND_WALK="x,y KeyW:2000 KeyA:1500"`. */
  async 'land-walk'(stage) {
    const [from = '0,0', ...steps] = (process.env['LAND_WALK'] ?? '').split(' '), [x = 0, y = 0] = from.split(',').map(Number), ann = await stage.join(`Ann${tag}`); await stands(stage, ann, x, y); console.log('starts', JSON.stringify(ann.at()));
    for (const step of steps) { const [key = '', ms = '1000'] = step.split(':'); await ann.key(key, Number(ms)); await stage.sleep(300); console.log(step, JSON.stringify(ann.at())); await ann.shot(`walk-${key}-${ms}`); }
  },
};
