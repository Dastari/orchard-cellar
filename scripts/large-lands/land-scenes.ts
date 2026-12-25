import { cp, mkdir, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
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
  /** Hands in the chunks of the land and publishes them; its painted pictures go where the client looks for them. */
  async 'land-publish'(stage) {
    const from = folder(), manifestJson = await readFile(join(from, 'manifest.json'), 'utf8'), manifest = JSON.parse(manifestJson) as WorldChunkManifest, { reducers } = stage.owner.world.connection, own = join(stage.chunkDir, String(manifest.spaceId)); await mkdir(own, { recursive: true });
    for (let at = 0; at < manifest.chunks.length; at += 8) await Promise.all(manifest.chunks.slice(at, at + 8).map(async ({ contentHash }) => { const file = join(from, `${contentHash}.bin`); await reducers.stageWorldChunkBlob({ bytes: new Uint8Array(await readFile(file)) }); await cp(file, join(own, `${contentHash}.bin`)); }));
    const pictures = join(from, 'pictures'), painted = (await readdir(pictures).catch(() => [])).filter((name) => /^[0-9a-f]{64}\.png$/u.test(name));
    for (let at = 0; at < painted.length; at += 32) await reducers.stageTerrainPictures({ pictures: await Promise.all(painted.slice(at, at + 32).map(async (name) => new Uint8Array(await readFile(join(pictures, name))))) });
    const began = Date.now(), { contentHash } = [...stage.owner.db.worldChunkShadow.iter()].find((row) => row.spaceId === 0n)!;
    await reducers.publishLandChunks({ manifestJson, contentHash, expectedRevision: revisionOf(stage) }); console.log(`published in ${Date.now() - began} ms`);
    for (const name of painted) for (const place of ['0', '1']) await cp(join(pictures, name), join(stage.chunkDir, place, name.replace('.png', '.bin')));
  },
  /** Pictures of places at hours of the day. */
  async 'land-look'(stage) {
    const eve = await stage.join(`Eve${tag}`), hours = (process.env['LAND_HOURS'] ?? '12 19').split(' ').map(Number);
    for (const place of (process.env['LAND_PLACES'] ?? '').split(' ')) {
      const [name = '', x = '0', y = '0', zoom = '2'] = place.split(','); await stands(stage, eve, Number(x), Number(y)); await eve.look(Number(zoom)); await stage.sleep(Number(process.env['LAND_WAIT'] ?? 12_000));
      for (const hour of hours) { await eve.light(hour); await stage.sleep(700); await eve.shot(`${name}-${hour}`); }
    }
  },
  /** Walks a way with the keys of a player: `LAND_WALK="x,y KeyW:2000 KeyA:1500"`. */
  async 'land-walk'(stage) {
    const [from = '0,0', ...steps] = (process.env['LAND_WALK'] ?? '').split(' '), [x = 0, y = 0] = from.split(',').map(Number), ann = await stage.join(`Ann${tag}`); await stands(stage, ann, x, y); console.log('starts', JSON.stringify(ann.at()));
    for (const step of steps) { const [key = '', ms = '1000'] = step.split(':'); await ann.key(key, Number(ms)); await stage.sleep(300); console.log(step, JSON.stringify(ann.at())); await ann.shot(`walk-${key}-${ms}`); }
  },
};
