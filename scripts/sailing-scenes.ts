import { connect, createServer, type Socket } from 'node:net';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { tables } from '@orchard/world-bindings';
import type { ShipHelm as ShipHelmTableRow } from '@orchard/world-bindings/types';
import { TILE_SIZE_FIXED, bootstrapContentRegistry, pacedShip, travelPace, type CollisionMap, type Vec2Fixed } from '../packages/sim/src/index.js';
import { DEFAULT_FREIGHT_PORTS } from '../packages/sim/src/living/freight.js';
import { HEADING_TURN, headingBetween, sailingShip, shipClear, type ShipPlace } from '../packages/sim/src/sailing.js';
import { assembleChunkLiveIslandRuntime, composeChunkIslandCollision } from '../packages/world/src/content/chunk-authority-runtime.js';
import { helmRow, type ShipHelm } from '../packages/client/src/ship-helm.js';
import { planSloopRouteToPort, simplifySloopWaypoints, tileCenterFixed, tileOfFixed } from './freight-voyage-helpers.js';
import { TrialPilot } from './sailing-trial-pilot.js';
import { touchHelmLayout } from '../packages/ui/src/touch-control-layout.js';
import type { Screen, Stage, Traveller } from './travel-connected.js';

/**
 * Real clients on ships with the new helm (Ship-D1): they press the keys of a player, and the world's own rows say what came of it.
 *
 *   TRAVEL_MAP=<map document of the live island> bash scripts/travel-world.sh up
 *   bash scripts/travel-world.sh play sailout      two players launch, board and set sail; E under sail
 *     sailmeet   ship on ship                      sailbreak   the line breaks at full sail, somebody looks on
 *     sailland   land in the way at three quays    sailanchor  anchor, step off, board again
 *     sailquays  sixteen headings at every quay    sailphone   thumbs and settings (TRAVEL_PHONE=phone or tall)
 *     sailclip   a film (sailing.webm)             sailmap     where the water is, in letters
 *
 * They need the harbours of the live island. Scenes may run side by side, but sailland and sailquays only alone: they lie where the others launch.
 */
export const SHIP_KINDS = ['orchard_sloop', 'fishing_smack', 'trading_ketch', 'mail_cutter'];
const run = promisify(execFile), ship = pacedShip(sailingShip('orchard_sloop')!, travelPace(bootstrapContentRegistry())), tag = Date.now().toString(36).slice(-4), QUAYS = DEFAULT_FREIGHT_PORTS;
const round = (value: number): number => Math.round(value * 10) / 10, degrees = (heading: number): number => Math.round(heading * 360 / HEADING_TURN);
export const say = (text: string, more: unknown = ''): void => console.log(text, more === '' ? '' : JSON.stringify(more));
let water: CollisionMap | null = null;

export async function sea(stage: Stage): Promise<CollisionMap> {
  if (water !== null) return water;
  const { owner } = stage, manifest = owner.manifest(), blobs = new Map<string, Uint8Array>();
  await Promise.all(manifest.chunks.map(async ({ contentHash }) => { blobs.set(contentHash, new Uint8Array(await readFile(join(stage.chunkDir, String(manifest.spaceId), `${contentHash}.bin`)))); }));
  const { contentHash } = [...owner.db.worldChunkShadow.iter()].find(row => row.spaceId === 0n)!;
  water = composeChunkIslandCollision(assembleChunkLiveIslandRuntime(manifest, hash => blobs.get(hash), { ...bootstrapContentRegistry(), contentHash }), 'water');
  await new Promise<void>((done, fail) => owner.world.connection.subscriptionBuilder().onApplied(() => done()).onError(() => fail(Error('no ships'))).subscribe([tables.shipHelm, ...SHIP_KINDS.map(kind => tables.worldNpc.where(row => row.kind.eq(kind))), tables.passageRider, tables.seaDrift, tables.worldClock]));
  return water;
}
export const wind = async (stage: Stage, direction: string): Promise<void> => { await stage.owner.world.connection.reducers.setWorldWindDirection({ direction }); };

export class Captain {
  boatId = 0n; readonly held = new Set<string>();
  constructor(readonly stage: Stage, readonly who: Traveller, readonly touch = false, readonly kind = 'orchard_sloop') {}
  get row(): ShipHelmTableRow | null { return this.stage.owner.db.shipHelm.boatId.find(this.boatId) ?? null; }
  get boat() { return this.stage.owner.db.worldNpc.id.find(this.boatId); }
  get tells() { const row = this.row!; return { tile: [round(row.x / TILE_SIZE_FIXED), round(row.y / TILE_SIZE_FIXED)], degrees: degrees(row.heading), speed: round(row.speed / ship.topSpeed), throttle: row.throttle, anchor: row.anchor, touching: row.touching }; }
  async until(label: string, check: () => boolean, ms = 30_000): Promise<void> { for (const end = Date.now() + ms; !check(); await this.stage.sleep(40)) if (Date.now() > end) { await this.who.shot(`stuck-${label.replaceAll(' ', '-')}`); throw Error(`${this.who.name}: ${label} took too long ${JSON.stringify(this.row === null ? null : this.tells)}`); } }
  /** Puts a new ship on the water with the mouse and boards it with E, as a player does. */
  async launch(from: readonly [number, number], to: readonly [number, number]): Promise<void> {
    const { who, stage } = this;
    // Only one can stand at the head of the quay: the next one waits for it.
    await who.lever('hotbar', this.kind, 1, 0); for (let tries = 0; ; tries += 1) try { await who.to(...from); break; } catch (error) { if (tries > 40 || !String(error).includes('blocked')) throw error; await stage.sleep(500); }
    await who.settled(); await who.lever('sink' as never); await who.key('Digit1'); await stage.sleep(400);
    const before = new Set([...stage.owner.db.worldNpc.iter()].map(({ id }) => id));
    for (const [x, y] of [[3, 1], [3, 1], [3, 2], [3, 2], [2, 3], [3, -1], [3, -2]] as const) {
      await this.aim(x, y); await who.key('KeyF'); await stage.sleep(700);
      const made = [...stage.owner.db.worldNpc.iter()].filter(({ id }) => !before.has(id)).sort((one, two) => Math.hypot(one.x - tileCenterFixed(...to).x, one.y - tileCenterFixed(...to).y) - Math.hypot(two.x - tileCenterFixed(...to).x, two.y - tileCenterFixed(...to).y))[0]; if (made !== undefined) { this.boatId = made.id; break; }
    }
    if (this.boatId === 0n) { await who.shot(`${who.name}-no-launch`); throw Error(`${who.name}: no ship on the water`); }
    await who.shot(`${who.name.slice(0, 3)}-launched`);
    await this.board();
  }
  /** The mouse on a tile, counted from the one the player stands on. */
  private async aim(tilesX: number, tilesY: number): Promise<void> {
    const { width, height } = this.who.page.viewportSize(); await this.who.page.mouse.move(width / 2 + tilesX * 32, height / 2 - 25 + tilesY * 32, { steps: 3 }); await this.stage.sleep(120);
  }
  /** On a phone somebody has touched the screen long before they board; the game shows the wording for touch from then on. */
  async board(): Promise<void> {
    if (this.touch) { const { width, height } = this.who.page.viewportSize(); await this.who.page.touchscreen.tap(width / 2, height * .2); await this.stage.sleep(200); } else await this.who.page.mouse.move(640, 90);
    await this.who.key('KeyE'); await this.until('aboard', () => this.boat?.rider?.toHexString() === this.who.identity, 8_000);
    await this.until('the helm', () => this.row?.pilot?.toHexString() === this.who.identity, 15_000);
  }
  async hold(code: string | null): Promise<void> {
    for (const key of [...this.held]) if (key !== code) { this.held.delete(key); await this.who.page.keyboard.up(key); }
    if (code !== null && !this.held.has(code)) { this.held.add(code); await this.who.page.keyboard.down(code); }
  }
  async sail(throttle: number): Promise<void> {
    for (let tries = 0; this.row!.throttle !== throttle && tries < 6; tries += 1) { await this.who.key(this.row!.throttle < throttle ? 'KeyW' : 'KeyS', 90); const was = this.row!.throttle; for (let at = 0; at < 25 && this.row!.throttle === was && was !== throttle; at += 1) await this.stage.sleep(40); }
    if (this.row!.throttle !== throttle) throw Error(`${this.who.name}: the sails do not answer ${JSON.stringify(this.tells)}`);
  }
  /** Holds A or D until the bow points there. */
  async turn(to: number, within = 5, ms = 20_000): Promise<void> {
    const goal = to * HEADING_TURN / 360, end = Date.now() + ms;
    for (;;) {
      const off = headingBetween(this.row!.heading, goal) * 360 / HEADING_TURN; if (Math.abs(off) < within) break;
      if (Date.now() > end) throw Error(`${this.who.name}: does not turn to ${to} ${JSON.stringify(this.tells)}`);
      await this.hold(off > 0 ? 'KeyD' : 'KeyA'); await this.stage.sleep(40);
    }
    await this.hold(null);
  }
  /** Sails a way over open water with the keys only. */
  async voyage(end: Vec2Fixed, port: { readonly tileX: number; readonly tileY: number }, ms = 150_000, stop: () => boolean = () => false): Promise<number> {
    const map = await sea(this.stage), tiles = planSloopRouteToPort(map, tileOfFixed(this.row!), port as never); if (tiles === null) throw Error('no way over water');
    const pilot = new TrialPilot([...simplifySloopWaypoints(map, tiles, 40).slice(1), end]), taps: ('up' | 'down')[] = [];
    for (const until = Date.now() + ms, helm = { tap: (way: 'up' | 'down') => { taps.push(way); } } as unknown as ShipHelm; !pilot.arrived && !stop(); await this.stage.sleep(45)) {
      if (Date.now() > until) throw Error(`${this.who.name}: the voyage took too long ${JSON.stringify(this.tells)}`);
      const row = helmRow(this.row!), wanted = pilot.hold(helm, row, ship);
      await this.hold({ idle: null, left: 'KeyA', right: 'KeyD', down: 'KeyS' }[wanted]);
      for (const tap of taps.splice(0)) await this.who.key(tap === 'up' ? 'KeyW' : 'KeyS', 70);
    }
    await this.hold(null); return pilot.backed;
  }
  /** Puts the ship somewhere at once; only the disposable module can do that. */
  async place({ x, y, heading }: ShipPlace): Promise<void> { await this.who.lever('ship' as never, `${Math.round(x)},${Math.round(y)},${Math.round(heading)}`); }
  async anchored(down: boolean): Promise<void> { if (!down) { await this.who.key('KeyR'); await this.until('anchor up', () => this.row!.anchor === 'up', 8_000); return; } await this.who.key('KeyR'); await this.until('anchor down', () => this.row!.anchor === 'down', 8_000); }
}
/** Somebody aboard a ship of their own, away from the head of the quay again. Scenes in other processes wait for their turn there. */
export async function captain(stage: Stage, name: string, screen: Screen, park: ShipPlace | null = null, compass = true, url?: string, kind = 'orchard_sloop'): Promise<Captain> {
  const who = await stage.join(`${name}${tag}`, screen, url), one = new Captain(stage, who, screen !== 'desktop', kind), turn = join(stage.chunkDir, '..', 'at-the-quay');
  if (compass) await who.lever('bag', 'compass', 1, 3);
  await who.light(12);
  for (let tries = 0; ; tries += 1) try { await mkdir(turn); break; } catch (error) { if (tries > 300) throw error; const old = await stat(turn).catch(() => null); if (old !== null && Date.now() - old.mtimeMs > 45_000) await rm(turn, { recursive: true, force: true }); else await stage.sleep(200); }
  try { await one.launch([219, 401], [222, 402]); await stage.sleep(300); await one.place(park ?? { ...tileCenterFixed(300 + Math.floor(Math.random() * 60), 220 + Math.floor(Math.random() * 40)), heading: HEADING_TURN / 4 }); await stage.sleep(400); } finally { await rm(turn, { recursive: true, force: true }); }
  await who.settled(); return one;
}

/** Everything the screen shows, picture by picture, and a film of it afterwards. */
export class Camera {
  private readonly frames: { readonly at: number; readonly data: Buffer }[] = []; private constructor(private readonly line: any, readonly name: string) {} // eslint-disable-line @typescript-eslint/no-explicit-any
  static async on(who: Traveller, name: string): Promise<Camera> {
    const line = await who.page.context().newCDPSession(who.page), camera = new Camera(line, name);
    line.on('Page.screencastFrame', ({ data, metadata, sessionId }: { data: string; metadata: { timestamp: number }; sessionId: number }) => { camera.frames.push({ at: metadata.timestamp, data: Buffer.from(data, 'base64') }); void line.send('Page.screencastFrameAck', { sessionId }).catch(() => undefined); });
    await line.send('Page.startScreencast', { format: 'jpeg', quality: 93, everyNthFrame: 1 }); return camera;
  }
  async cut(out: string, rate = 25): Promise<void> {
    await this.line.send('Page.stopScreencast'); const { frames } = this, first = frames[0]!.at, seconds = frames.at(-1)!.at - first, dir = join(out, `${this.name}-frames`);
    await rm(dir, { recursive: true, force: true }); await mkdir(dir, { recursive: true });
    const parts: Buffer[] = []; for (let at = 0, picture = 0; picture < seconds * rate; picture += 1) { while (at < frames.length - 1 && frames[at + 1]!.at - first <= picture / rate) at += 1; parts.push(frames[at]!.data); }
    say(`${this.name}: ${round(seconds)} s, ${round(frames.length / seconds)} pictures a second`);
    await writeFile(join(dir, 'all.mjpeg'), Buffer.concat(parts));
    const cache = join(homedir(), '.cache/ms-playwright'), ffmpeg = (await readdir(cache)).filter(entry => entry.startsWith('ffmpeg-')).sort().at(-1); if (ffmpeg === undefined) { say('no ffmpeg of Playwright: the pictures stay as all.mjpeg'); return; }
    await run(join(cache, ffmpeg, 'ffmpeg-linux'), ['-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(rate), '-i', join(dir, 'all.mjpeg'), '-c:v', 'vp8', '-qmin', '0', '-qmax', '28', '-crf', '8', '-b:v', '8M', '-threads', '4', '-deadline', 'realtime', '-cpu-used', '4', join(out, `${this.name}.webm`)], { maxBuffer: 1 << 26 });
  }
}
/** A line of one's own to the client's server, which can be cut like a mobile connection in a tunnel. */
/** `delay`: ms that every word needs on its way, there and back again. */
export async function line(stage: Stage, delay = 0): Promise<{ readonly url: string; cut(): void; mend(): void }> {
  const to = new URL(stage.url), sockets = new Set<Socket>(); let open = true;
  const server = createServer(near => {
    if (!open) { near.destroy(); return; }
    const far = connect(Number(to.port), to.hostname);
    for (const one of [near, far]) { sockets.add(one); one.on('error', () => undefined); one.on('close', () => { sockets.delete(one); near.destroy(); far.destroy(); }); }
    if (delay === 0) { near.pipe(far); far.pipe(near); return; }
    for (const [from, to] of [[near, far], [far, near]] as const) from.on('data', data => { setTimeout(() => { if (!to.destroyed) to.write(data); }, delay / 2); });
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done)); server.unref();
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, cut() { open = false; for (const one of sockets) one.destroy(); }, mend() { open = true; } };
}
export const near = (map: CollisionMap, tile: readonly [number, number], heading: number, reach = 9): ShipPlace => {
  let best: ShipPlace | null = null, least = Infinity; const at = tileCenterFixed(...tile), step = TILE_SIZE_FIXED / 8;
  for (let y = -reach * 8; y <= reach * 8; y += 1) for (let x = -reach * 8; x <= reach * 8; x += 1) { const far = x * x + y * y; if (far < least) { const place = { x: at.x + x * step, y: at.y + y * step, heading }; if (shipClear(ship, place, map)) { best = place; least = far; } } }
  if (best === null) throw Error(`no water at ${tile.join()}`); return best;
};
export const OUT = { ada: { ...tileCenterFixed(230, 407), heading: HEADING_TURN / 4 }, ben: { ...tileCenterFixed(230, 397), heading: HEADING_TURN / 4 } };

/** Two ships on open water, near each other. */
async function atSea(stage: Stage, url?: string): Promise<{ readonly ada: Captain; readonly ben: Captain }> {
  await sea(stage); await wind(stage, 'e'); const ada = await captain(stage, 'Ann', 'desktop'), at = tileCenterFixed(300 + Math.floor(Math.random() * 60), 262 + Math.floor(Math.random() * 12)), heading = HEADING_TURN / 4;
  const ben = await captain(stage, 'Bob', 'desktop', null, false, url); await ada.place({ x: at.x - 9 * TILE_SIZE_FIXED, y: at.y, heading }); await ben.place({ ...at, heading }); await stage.sleep(400); await Promise.all([ada.who.settled(), ben.who.settled()]); return { ada, ben };
}

export const SAILING_SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = {
  /** Where the water is, one letter for four tiles. */
  async sailmap(stage) {
    const map = await sea(stage); for (let y = 150; y < 460; y += 4) { let row = `${y} `; for (let x = 180; x < 700; x += 4) row += map.blocked[y * map.width + x] === 0 ? '.' : '#'; console.log(row); }
  },
  /** Two ships at one quay and out to sea; E under sail. */
  async sailout(stage) {
    await sea(stage); await wind(stage, 'e');
    const ada = await captain(stage, 'Ada', 'desktop', OUT.ada), ben = await captain(stage, 'Ben', 'desktop', OUT.ben, false);
    say('PASS both launched and boarded with the keys', [ada.tells, ben.tells]); await Promise.all([ada.who.shot('1-aboard-compass'), ben.who.shot('1-aboard-no-compass')]);
    const goal = tileCenterFixed(445, 291), port = QUAYS['orchard:quay']!;
    await Promise.all([ada, ben].map(async one => { await one.voyage(goal, port, 40_000, () => one.row!.speed > ship.topSpeed * .8); await one.who.shot(`2-full-sail-${one.who.name.slice(0, 3)}`); say('PASS full sail', one.tells); }));
    await ben.who.key('KeyE'); await ben.until('the sails down after E', () => ben.row!.throttle === 0, 5_000); await stage.sleep(700); await ben.who.shot('3-e-under-sail'); await ben.until('rest', () => ben.row!.speed === 0, 8_000); await stage.sleep(800);
    say(`${ben.boat?.rider?.toHexString() === ben.who.identity ? 'PASS' : 'LOOK'} E under sail lowers the sails; aboard out at sea`, ben.tells);
  },
  /** One ship sails at another that lies still. */
  async sailmeet(stage) {
    const { ada, ben } = await atSea(stage), { x, y } = ben.row!; await ada.place({ x: x - 9 * TILE_SIZE_FIXED, y, heading: HEADING_TURN / 4 }); await ada.who.settled(); await ada.who.shot('4-before-the-other');
    let closest = Infinity; const watch = setInterval(() => { closest = Math.min(closest, Math.hypot(ada.row!.x - ben.row!.x, ada.row!.y - ben.row!.y) / TILE_SIZE_FIXED); }, 30);
    await ada.sail(1); await ada.until('alongside', () => ada.row!.x > x - 1.5 * TILE_SIZE_FIXED || ada.row!.touching > 20, 12_000); await Promise.all([ada.who.shot('4-on-the-other'), ben.who.shot('4-run-into')]); await stage.sleep(2000); clearInterval(watch);
    say('LOOK ship on ship: closest in tiles', [round(closest), ada.tells, ben.tells]);
  },
  /** The line of one breaks at full sail, the other looks on. */
  async sailbreak(stage) {
    const cable = await line(stage), { ada, ben } = await atSea(stage, cable.url); await ben.turn(90); await ben.sail(2); await ben.until('full sail', () => ben.row!.speed > ship.topSpeed * .8);
    const broke = { ...ben.row! }, at = Date.now(); cable.cut(); await stage.sleep(1500); await ben.who.shot('5-line-cut'); await ben.until('the ship to stop by itself', () => ben.row!.speed === 0 && ben.row!.throttle === 0, 15_000);
    say('PASS the line broke at full sail', { stillAfter: round((Date.now() - at) / 1000), tiles: round(Math.hypot(ben.row!.x - broke.x, ben.row!.y - broke.y) / TILE_SIZE_FIXED), pilot: ben.row!.pilot === undefined ? 'nobody' : 'still named' }); await stage.sleep(1000); await ben.who.shot('5-line-cut-later'); await ada.place({ x: ben.row!.x - 6 * TILE_SIZE_FIXED, y: ben.row!.y - 4 * TILE_SIZE_FIXED, heading: HEADING_TURN / 4 }); await stage.sleep(1500); await ada.who.shot('5-lost-seen-by-the-other');
    const rest = { x: ben.row!.x, y: ben.row!.y }; cable.mend(); await ada.place({ x: rest.x - 6 * TILE_SIZE_FIXED, y: rest.y - 4 * TILE_SIZE_FIXED, heading: HEADING_TURN / 4 });
    await ben.until('the helm after the break', () => ben.row!.pilot?.toHexString() === ben.who.identity, 60_000); await ben.who.settled(); say('back after', round((Date.now() - at) / 1000)); await ben.who.light(12); await stage.sleep(600); await Promise.all([ben.who.shot('5-line-mended'), ada.who.shot('5-seen-by-the-other')]);
    if (ben.row!.x !== rest.x || ben.row!.y !== rest.y) throw Error('the ship moved while nobody was there'); await ben.sail(1); await ben.until('way again', () => ben.row!.speed > ship.topSpeed / 4); say('PASS back at the helm and under sail again', ben.tells);
  },
  /** Land in the way: full sail at a quay, then off again with the pole. */
  async sailland(stage) {
    const map = await sea(stage); await wind(stage, 'e'); const ada = await captain(stage, 'Ivo', 'desktop');
    for (const [name, tile, heading] of [['orchard', [442, 291], 180], ['cinderwake', [644, 207], 90], ['willow', [222, 401], 270]] as const) {
      const lies = near(map, tile, heading * HEADING_TURN / 360), angle = heading * Math.PI / 180, back = { ...lies, x: lies.x - Math.sin(angle) * 9 * TILE_SIZE_FIXED, y: lies.y + Math.cos(angle) * 9 * TILE_SIZE_FIXED };
      if (!shipClear(ship, back, map)) { say(`LOOK ${name}: no room for a run-up`); continue; }
      await ada.place(back); await ada.who.settled(); await stage.sleep(500); await ada.sail(2); await ada.until('the land', () => ada.row!.touching > 0 || (ada.row!.throttle === 0 && ada.row!.speed === 0), 15_000); await stage.sleep(1200); await ada.who.shot(`6-aground-${name}`);
      const held = shipClear(ship, ada.row!, map); say(`${held ? 'PASS' : 'FAIL'} ${name}: the land stops the ship`, ada.tells);
      await ada.sail(0); await ada.until('rest', () => ada.row!.speed === 0); const from = { ...ada.row! }; await ada.hold('KeyS'); await stage.sleep(3000); await ada.hold(null); await ada.until('rest', () => ada.row!.speed === 0);
      say('PASS the pole takes it off again: tiles', round(Math.hypot(ada.row!.x - from.x, ada.row!.y - from.y) / TILE_SIZE_FIXED));
    }
  },
  /** Anchor, off and on again. */
  async sailanchor(stage) {
    const map = await sea(stage); await wind(stage, 'e'); const ada = await captain(stage, 'Jan', 'desktop');
    await ada.place(near(map, [442, 291], HEADING_TURN / 4)); await ada.who.settled(); await stage.sleep(500); await ada.anchored(true); await stage.sleep(300); await ada.who.shot('7-at-anchor'); const lying = { x: ada.row!.x, y: ada.row!.y };
    await ada.who.key('KeyW'); await stage.sleep(1500); if (ada.row!.speed !== 0) throw Error('it sails at anchor'); say('PASS at anchor no sail moves it', ada.tells);
    await ada.who.key('KeyE'); await ada.until('ashore', () => ada.boat?.rider === undefined, 6_000); await stage.sleep(900); await ada.who.shot('7-ashore'); say('PASS stepped off beside the ship', ada.who.at());
    await ada.board(); await stage.sleep(900); await ada.who.shot('7-aboard-again'); if (ada.row!.anchor !== 'down' || ada.row!.x !== lying.x || ada.row!.y !== lying.y) throw Error('the anchor did not hold'); await ada.anchored(false); await ada.sail(1); await ada.until('way', () => ada.row!.speed > 0); await ada.sail(0); say('PASS aboard again, anchor up, under way', ada.tells);
  },
  /** One ship close to every quay on all sixteen headings: `TRAVEL_QUAY=x,y,name` for another place. */
  async sailquays(stage) {
    const map = await sea(stage), cat = await captain(stage, 'Cat', 'desktop'), other = process.env['TRAVEL_QUAY']?.split(',');
    const places = other ? [[other[2] ?? 'place', [Number(other[0]), Number(other[1])]] as const] : (['willowharbour:freight_quay', 'orchard:quay', 'cinderwake:quay'] as const).map(id => [id.split(':')[0]!, [QUAYS[id]!.tileX, QUAYS[id]!.tileY]] as const);
    for (const [name, tile] of places) for (let picture = 0; picture < 16; picture += 1) {
      const place = near(map, tile as readonly [number, number], picture * HEADING_TURN / 16); await cat.place(place); if (picture === 0) await cat.who.settled(); await stage.sleep(650);
      await cat.who.page.screenshot({ path: join(stage.out, `quay-${name}-${String(picture).padStart(2, '0')}.png`), clip: { x: 460, y: 190, width: 360, height: 340 } });
    }
  },
  /** The film for the owner. */
  async sailclip(stage) {
    await sea(stage); await wind(stage, 'e'); const eve = await captain(stage, 'Eve', 'desktop', OUT.ada); await eve.who.light(10.5); await stage.sleep(1500);
    const tile = () => eve.row!.x / TILE_SIZE_FIXED, home = tileCenterFixed(227, 407), far = () => Math.hypot(home.x - eve.row!.x, home.y - eve.row!.y) / TILE_SIZE_FIXED, bearing = () => (Math.atan2(home.x - eve.row!.x, eve.row!.y - home.y) * 180 / Math.PI + 360) % 360, camera = await Camera.on(eve.who, 'sailing'); await stage.sleep(1200);
    await eve.sail(1); await stage.sleep(1500); await eve.sail(2); await eve.until('some way', () => tile() > 230); await eve.who.shot('clip-wind-behind'); await eve.until('open water', () => tile() > 240);
    await eve.turn(15); await stage.sleep(300); await eve.turn(165); await eve.who.shot('clip-wind-side'); await eve.turn(265); await eve.turn(bearing(), 4); await stage.sleep(700); await eve.who.shot('clip-wind-ahead');
    for (const end = Date.now() + 25_000; far() > 6 && Date.now() < end; await stage.sleep(120)) await eve.turn(bearing(), 5); await eve.sail(0); await eve.until('slow', () => eve.row!.speed < ship.topSpeed / 4); await eve.anchored(true); await stage.sleep(1800); await eve.who.shot('clip-anchor'); say('at the end', eve.tells); await camera.cut(stage.out);
  },
  /** On a phone: tiller, sails, anchor, and the settings page with the line that switches the steering. */
  async sailphone(stage) {
    await sea(stage); await wind(stage, 'e');
    const screen = (process.env['TRAVEL_PHONE'] ?? 'phone') as Screen, fox = await captain(stage, screen === 'phone' ? 'Fox' : 'Gil', screen, OUT.ada), { page } = fox.who, { width, height } = page.viewportSize() as { width: number; height: number };
    await fox.who.shot(`phone-${screen}-aboard`);
    // Two thumbs: the right one sets more sail while the left one holds the tiller over.
    const at = touchHelmLayout(width, height), middle = (r: { x: number; y: number; width: number; height: number }) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 }), cdp = await page.context().newCDPSession(page as never), left = { ...middle(at.tiller), id: 1 }, more = { ...middle(at.more), id: 2 };
    const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: { x: number; y: number; id: number }[]) => { await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points } as never); await stage.sleep(120); };
    const tap = async (rect: { x: number; y: number; width: number; height: number }) => { await touch('touchStart', { ...middle(rect), id: 3 }); await touch('touchEnd'); await stage.sleep(350); };
    await tap(at.more); await fox.until('half sail', () => fox.row!.throttle === 1, 5_000); const was = fox.row!.heading;
    await touch('touchStart', left); await touch('touchMove', { ...left, x: left.x + 34 }); await touch('touchStart', { ...left, x: left.x + 34 }, more); await touch('touchMove', { ...left, x: left.x + 34 }); await fox.until('full sail', () => fox.row!.throttle === 2, 5_000);
    await stage.sleep(1200); await fox.who.shot(`phone-${screen}-turning`); await touch('touchEnd'); await stage.sleep(600); const turned = headingBetween(was, fox.row!.heading), after = fox.row!.heading; await stage.sleep(600);
    if (turned < HEADING_TURN / 18 || Math.abs(headingBetween(after, fox.row!.heading)) > HEADING_TURN / 90) throw Error(`the tiller: ${turned} ${headingBetween(after, fox.row!.heading)}`); say('PASS tiller right with full sail set by the other thumb, and it springs back', [Math.round(turned * 360 / HEADING_TURN), fox.tells]);
    await tap(at.less); await tap(at.less); await fox.until('sails down', () => fox.row!.throttle === 0, 5_000); say('PASS sails down with the thumb', fox.tells);
    // The settings page, with the line for the steering.
    await fox.who.key('Escape'); await stage.sleep(900); await fox.who.shot(`phone-${screen}-menu`);
    const settings = screen === 'phone' ? { x: 422, y: 174 } : { x: 194, y: 370 }; await tap({ ...settings, width: 0, height: 0 }); await stage.sleep(700); await fox.who.shot(`phone-${screen}-settings`);
    for (let pull = 1; pull <= 3; pull += 1) { const from = { x: width / 2 - 60, y: height * .7, id: 4 }; await touch('touchStart', from); for (let step = 1; step <= 6; step += 1) await touch('touchMove', { ...from, y: from.y - step * height * .08 }); await touch('touchEnd'); await stage.sleep(500); await fox.who.shot(`phone-${screen}-settings-${pull}`); }
  },
};
