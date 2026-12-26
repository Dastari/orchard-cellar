import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
  DELVE_THEMES, ROGUE_ROOM_SIZE_TILES as SIZE, delveFixtureTile, delveRoomNow, delveSolved, delveTrapStrikes, generateRogueRoomLayout, isDelveTrap, useDelveFixture,
  type DelveRoomKind, type DelveRoomNow, type DelveTheme, type RogueTilePoint,
} from '../packages/sim/src/index.js';
import type { Stage, Traveller } from './travel-connected.js';

/** Runs through the Delve in the disposable world of scripts/travel-world.sh, played by keys and mouse like a person. */
const tag = Date.now().toString(36).slice(-4), TILE = 256, FEET = 144;
interface Seen {
  readonly run: { readonly seed: number; readonly roomNumber: number; readonly roomKind: string; readonly theme: string; readonly phase: string; readonly marks?: string; readonly wave: number; readonly currency: number } | null;
  readonly x: number; readonly y: number; readonly health: number; readonly tick: number; readonly unit: number;
  readonly enemies: readonly { readonly x: number; readonly y: number; readonly health: number }[]; readonly exits: readonly { readonly slot: number; readonly tileX: number; readonly tileY: number; readonly destinationKind: string }[];
  readonly offers: readonly { readonly slot: number; readonly cost: number }[]; readonly finds: readonly { readonly itemKind: string; readonly secured: number; readonly loose: number }[]; readonly keys: number;
}
const LOOK = `(() => { const s = window.__orchardOverworld.snapshot(), p = s.players.find(row => row.identity.toHexString() === s.identityHex), run = s.rogueRun;
  return { run: run && { seed: run.seed, roomNumber: run.roomNumber, roomKind: run.roomKind, theme: run.theme, phase: run.phase, marks: run.marks, wave: run.wave, currency: run.currency },
    x: p.x, y: p.y, health: s.stats?.healthCenti ?? 0, tick: Number(s.clock?.authorityTick ?? 0n),
    enemies: [...s.npcs].filter(n => n.health > 0 && n.spaceId === p.spaceId && (s.__ids ??= new Set([...s.rogueEnemyProfiles].map(row => row.npcId))).has(n.id)).map(n => ({ x: n.x, y: n.y, health: n.health })),
    exits: [...s.rogueRoomExits].map(e => ({ slot: e.slot, tileX: e.tileX, tileY: e.tileY, destinationKind: e.destinationKind })), offers: [...s.rogueRewardOffers].map(o => ({ slot: o.slot, cost: o.cost })),
    finds: (s.delveState?.finds ?? []).map(f => ({ itemKind: f.itemKind, secured: f.secured, loose: f.loose })), keys: s.delveState?.keys ?? 0 }; })()`;
const KEYS = { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' } as const;

export class Delver {
  private held = new Set<string>(); readonly log: string[] = [];
  constructor(readonly stage: Stage, readonly who: Traveller) {}
  async see(): Promise<Seen> { return await this.who.page.evaluate(LOOK) as Seen; }
  private async hold(keys: readonly string[]): Promise<void> {
    for (const key of [...this.held]) if (!keys.includes(key)) { await this.who.page.keyboard.up(key); this.held.delete(key); }
    for (const key of keys) if (!this.held.has(key)) { await this.who.page.keyboard.down(key); this.held.add(key); }
  }
  still(): Promise<void> { return this.hold([]); }
  /** On a slow computer the place one reads is an old one: a short step, then a look until one stands there. `DELVE_STEPS=long` holds the keys. */
  private async short(from: Seen): Promise<void> {
    if (process.env['DELVE_STEPS'] === 'long' || this.held.size === 0) return;
    await this.stage.sleep(110); await this.still(); let last = from;
    for (let look = 0, calm = 0; look < 14 && calm < 2; look += 1) { await this.stage.sleep(50); const now = await this.see(); calm = now.x === last.x && now.y === last.y && (look > 3 || now.x !== from.x || now.y !== from.y) ? calm + 1 : 0; last = now; }
  }
  room(seen: Seen): { readonly now: DelveRoomNow | null; readonly blocked: Uint8Array } {
    const now = seen.run === null ? null : delveRoomNow(seen.run);
    return { now, blocked: now?.blocked ?? (seen.run === null ? new Uint8Array(SIZE * SIZE) : Uint8Array.from(generateRogueRoomLayout(seen.run.seed, seen.run.roomNumber, seen.run.roomKind as never).blocked)) };
  }
  static way(blocked: Uint8Array, from: RogueTilePoint, goal: (x: number, y: number) => boolean, dear: (x: number, y: number) => number = () => 0): RogueTilePoint[] | null {
    const cost = new Float64Array(SIZE * SIZE).fill(Infinity), back = new Int32Array(SIZE * SIZE).fill(-1), open: number[] = [from.tileY * SIZE + from.tileX]; cost[open[0]!] = 0;
    while (open.length > 0) {
      open.sort((a, b) => cost[a]! - cost[b]!); const at = open.shift()!, x = at % SIZE, y = Math.floor(at / SIZE);
      if (goal(x, y)) { const way: RogueTilePoint[] = []; for (let step = at; step !== -1; step = back[step]!) way.unshift({ tileX: step % SIZE, tileY: Math.floor(step / SIZE) }); return way; }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx, ny = y + dy, next = ny * SIZE + nx; if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE || blocked[next] === 1) continue;
        const price = cost[at]! + 1 + dear(nx, ny); if (price < cost[next]!) { cost[next] = price; back[next] = at; if (!open.includes(next)) open.push(next); }
      }
    }
    return null;
  }
  feet(seen: Seen): RogueTilePoint { return { tileX: Math.floor(seen.x / TILE), tileY: Math.floor((seen.y - FEET) / TILE) }; }
  /** Walks until `goal` holds for the tile one stands on. Waits before traps until they rest. */
  async walk(goal: (x: number, y: number) => boolean, ms = 30_000, minding = true): Promise<boolean> {
    let last = '', stuck = 0;
    for (const end = Date.now() + ms; Date.now() < end;) {
      const seen = await this.see(), at = this.feet(seen), { now, blocked } = this.room(seen);
      if (goal(at.tileX, at.tileY)) { await this.still(); return true; }
      const way = Delver.way(blocked, at, goal, now === null ? undefined : (x, y) => now.layout.fixtures.some(f => isDelveTrap(f) && (f.kind === 'darts' ? f.tileX === x && y > f.tileY && y <= f.tileY + f.reach : f.tileX === x && f.tileY === y)) ? 3 : 0);
      if (way === null || way.length < 2) { await this.still(); return false; }
      const next = way[1]!, safe = !minding || now === null || [0, 3, 6, 9, 12].every(ahead => delveTrapStrikes(now.layout, next.tileX, next.tileY, seen.tick + ahead, now.marks) === null) || delveTrapStrikes(now.layout, at.tileX, at.tileY, seen.tick + 4, now.marks) !== null;
      const toX = (next.tileX + .5) * TILE - seen.x, toY = (next.tileY + .5) * TILE + FEET - seen.y, keys: string[] = [];
      if (safe) { if (Math.abs(toX) > TILE * .12) keys.push(toX > 0 ? KEYS.right : KEYS.left); if (Math.abs(toY) > TILE * .12) keys.push(toY > 0 ? KEYS.down : KEYS.up); }
      await this.hold(keys); await this.short(seen);
      const here = `${Math.round(seen.x / 12)}:${Math.round(seen.y / 12)}`; stuck = safe && here === last ? stuck + 1 : 0; last = here;
      if (stuck > 25) { await this.hold([[KEYS.left, KEYS.right, KEYS.up, KEYS.down][Math.floor(Math.random() * 4)]!]); await this.stage.sleep(220); stuck = 0; }
      await this.stage.sleep(45);
    }
    await this.still(); return false;
  }
  /** Fights until nobody stands. `healing`: a lever keeps them alive, so a film shows the whole run. */
  async fight(ms = 90_000, healing = true): Promise<void> {
    const { page } = this.who, { width, height } = page.viewportSize();
    for (const end = Date.now() + ms; Date.now() < end;) {
      const seen = await this.see(); if (seen.run === null || seen.run.phase !== 'combat') break;
      if (healing && seen.health < 5_000) await this.who.lever('heal').catch(() => undefined);
      const near = [...seen.enemies].sort((a, b) => Math.hypot(a.x - seen.x, a.y - seen.y) - Math.hypot(b.x - seen.x, b.y - seen.y))[0];
      if (near === undefined) { await this.still(); await this.stage.sleep(120); continue; }
      const away = Math.hypot(near.x - seen.x, near.y - seen.y) / TILE;
      if (away > 1.5) { const x = Math.floor(near.x / TILE), y = Math.floor((near.y - FEET) / TILE); await this.step(seen, (a, b) => Math.abs(a - x) + Math.abs(b - y) <= 1); await this.stage.sleep(60); continue; }
      await this.still(); const zoom: number = await page.evaluate('window.__orchardOverworld.diagnostics().worldZoom ?? 3');
      // The camera stops at the edge of the room, so nobody stands in the middle of the screen there.
      const on = (at: number, me: number, screen: number): number => { const view = screen / zoom, room = SIZE * 16; return (at / 16 - (room <= view ? (room - view) / 2 : Math.min(room - view, Math.max(0, me / 16 - view / 2)))) * zoom; };
      await page.mouse.move(on(near.x, seen.x, width), on(near.y, seen.y, height) - 8 * zoom); await page.mouse.down(); await this.stage.sleep(60); await page.mouse.up(); // The click only takes the target. F strikes, and only what stands before one's face.
      const dx = near.x - seen.x, dy = near.y - seen.y; await this.who.key(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? KEYS.right : KEYS.left) : dy > 0 ? KEYS.down : KEYS.up, 50); await this.who.key('KeyF'); await this.stage.sleep(240);
    }
    await this.still();
  }
  private async step(seen: Seen, goal: (x: number, y: number) => boolean): Promise<void> {
    const at = this.feet(seen), way = Delver.way(this.room(seen).blocked, at, goal); if (way === null || way.length < 2) { await this.still(); return; }
    const next = way[Math.min(2, way.length - 1)]!, toX = (next.tileX + .5) * TILE - seen.x, toY = (next.tileY + .5) * TILE + FEET - seen.y;
    await this.hold([...(Math.abs(toX) > TILE * .2 ? [toX > 0 ? KEYS.right : KEYS.left] : []), ...(Math.abs(toY) > TILE * .2 ? [toY > 0 ? KEYS.down : KEYS.up] : [])]); await this.short(seen);
  }
  /** Beside a fixture, and E. */
  async use(id: number, from?: RogueTilePoint): Promise<void> {
    const seen = await this.see(), { now } = this.room(seen), fixture = now!.layout.fixtures[id]!, tile = delveFixtureTile(fixture, now!.marks);
    const there = from ?? null; await this.walk((x, y) => there !== null ? x === there.tileX && y === there.tileY : Math.abs(x - tile.tileX) + Math.abs(y - tile.tileY) === 1, 40_000);
    const before = (await this.see()).run?.marks;
    for (let presses = 0; presses < 4; presses += 1) { await this.who.key('KeyE'); for (let wait = 0; wait < 50; wait += 1) { await this.stage.sleep(60); if ((await this.see()).run?.marks !== before) return; } }
    await this.who.shot(`stuck-${fixture.kind}-${id}`); this.log.push(`fixture ${id} (${fixture.kind}) did not move`);
  }
  /** Solves the riddle of the room the way a person would, by trying in mind first. */
  async solve(): Promise<void> {
    const { now } = this.room(await this.see()); if (now === null || now.layout.puzzle === null) return;
    const { layout } = now;
    if (layout.puzzle === 'water') { await this.use(layout.fixtures.find(f => f.kind === 'valve' && f.tileY > 18)!.id); return; }
    if (layout.puzzle === 'weights') return this.push(now);
    const turns = layout.fixtures.filter(f => f.kind === 'lever' || f.kind === 'mirror');
    for (let choice = 0; choice < 2 ** turns.length; choice += 1) {
      let marks = now.marks; for (const [bit, fixture] of turns.entries()) if ((choice >> bit & 1) === 1) { const used = useDelveFixture(layout, marks, fixture.id, { tileX: fixture.tileX, tileY: fixture.tileY + 1 }, []); if (used.refusal === null) marks = used.marks; }
      if (!delveSolved(layout, marks)) continue;
      for (const [bit, fixture] of turns.entries()) if ((choice >> bit & 1) === 1) await this.use(fixture.id);
      return;
    }
  }
  private async push(now: DelveRoomNow): Promise<void> {
    const { layout } = now, stones = layout.fixtures.filter(f => f.kind === 'block'), plates = layout.fixtures.filter(f => f.kind === 'plate');
    const key = (at: readonly number[], me: number): string => `${at.join(',')}|${me}`;
    interface Node { readonly at: readonly number[]; readonly me: number; readonly back: Node | null; readonly push: { readonly id: number; readonly from: RogueTilePoint } | null }
    const start: Node = { at: stones.map(stone => now.marks[stone.id]!), me: layout.playerSpawn.tileY * SIZE + layout.playerSpawn.tileX, back: null, push: null }, seen = new Set([key(start.at, 0)]), open = [start];
    const lacks = (node: Node): number => plates.reduce((sum, plate) => sum + Math.min(...node.at.map(at => Math.abs(at % SIZE - plate.tileX) + Math.abs(Math.floor(at / SIZE) - plate.tileY))), 0);
    for (let node = open.shift(); node !== undefined; node = open.sort((a, b) => lacks(a) - lacks(b)).shift()) {
      const marks = [...now.marks]; stones.forEach((stone, index) => { marks[stone.id] = node!.at[index]!; });
      if (plates.every(plate => node!.at.includes(plate.tileY * SIZE + plate.tileX))) {
        const steps: NonNullable<Node['push']>[] = []; for (let step: Node | null = node; step !== null; step = step.back) if (step.push !== null) steps.unshift(step.push);
        for (const step of steps) await this.use(step.id, step.from); return;
      }
      const blocked = layout.blocked.slice(); for (const f of layout.fixtures) if (f.solid && f.kind !== 'block') blocked[f.tileY * SIZE + f.tileX] = 1; for (const at of node.at) blocked[at] = 1;
      for (const [index, stone] of stones.entries()) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const at = node.at[index]!, from = { tileX: at % SIZE - dx, tileY: Math.floor(at / SIZE) - dy }; if (Delver.way(blocked, { tileX: node.me % SIZE, tileY: Math.floor(node.me / SIZE) }, (x, y) => x === from.tileX && y === from.tileY) === null) continue;
        const used = useDelveFixture(layout, marks, stone.id, from, []); if (used.refusal !== null) continue;
        const next = node.at.map((value, other) => other === index ? used.marks[stone.id]! : value), name = key(next, 0); if (seen.has(name)) continue;
        seen.add(name); open.push({ at: next, me: from.tileY * SIZE + from.tileX, back: node, push: { id: stone.id, from } });
      }
    }
    this.log.push('the stones have no way');
  }
  /** What a room asks for, then a boon, then the door of the wished kind. False when the run is over. */
  async room1(wish: readonly string[], healing = true): Promise<boolean> {
    let seen = await this.see(); if (seen.run === null) return false;
    const { roomNumber, roomKind, theme } = seen.run, began = Date.now();
    if (seen.run.phase === 'combat') await this.fight(120_000, healing);
    seen = await this.see(); if (seen.run === null) return false;
    if (seen.run.phase === 'reward') await this.boon();
    seen = await this.see(); if (seen.run === null) return false;
    if (seen.run.roomKind === 'puzzle') await this.solve();
    const { now } = this.room(seen);
    if (now !== null) for (const fixture of now.layout.fixtures) {
      if (fixture.kind === 'chest') await this.use(fixture.id);
      if (fixture.kind === 'vein') for (let blow = 0; blow < 5 && (this.room(await this.see()).now?.marks[fixture.id] ?? 0) > 0; blow += 1) await this.use(fixture.id);
    }
    seen = await this.see(); const doors = [...seen.exits].sort((a, b) => rank(wish, a.destinationKind) - rank(wish, b.destinationKind)), door = doors[0];
    this.log.push(`room ${roomNumber + 1} ${theme}/${roomKind}: ${((Date.now() - began) / 1000).toFixed(0)} s, health ${Math.round(seen.health / 100)}, embers ${seen.run?.currency}, keys ${seen.keys}, finds ${seen.finds.map(f => `${f.itemKind} ${f.secured}+${f.loose}`).join(', ') || '-'} → ${door?.destinationKind ?? 'no door'} of ${doors.map(d => d.destinationKind).join('/')}`);
    if (door === undefined) return false;
    await this.walk((x, y) => Math.abs(x - door.tileX) <= 1 && y >= door.tileY && y <= door.tileY + 1, 60_000);
    for (let presses = 0; presses < 8; presses += 1) { await this.who.key('KeyE'); await this.stage.sleep(500); const after = await this.see(); if (after.run === null) return false; if (after.run.roomNumber !== roomNumber) { await this.stage.sleep(500); return true; } }
    this.log.push(`door ${door.destinationKind} stayed shut`); return false;
  }
  async boon(): Promise<void> {
    for (let tries = 0; tries < 12; tries += 1) {
      const seen = await this.see(); if (seen.run === null || seen.run.phase !== 'reward') return;
      const offer = seen.offers.find(o => o.cost <= seen.run!.currency); await this.stage.sleep(700);
      await this.who.key(offer === undefined ? 'Escape' : `Digit${offer.slot + 1}`); await this.stage.sleep(400);
    }
  }
}
const rank = (wish: readonly string[], kind: string): number => { const at = wish.indexOf(kind); return at < 0 ? 99 : at; };

export async function goDown(stage: Stage, name: string, sword = 'gold_sword', friendOf?: Delver, tileX = 12): Promise<Delver> {
  const who = await stage.join(`${name}${tag}`); await who.look(3);
  await who.lever('hotbar', process.env['DELVE_SWORD'] ?? sword, 1, 0); await who.lever('bag', 'iron_pickaxe', 1, 3); await who.lever('skill', 'combat', Number(process.env['DELVE_SKILL'] ?? 60_000));
  if (friendOf !== undefined) await who.lever('party', friendOf.who.identity);
  await who.lever('space', 'space:delve_lobby', tileX, 8); await stage.sleep(3500); await who.settled(); await who.lever('heal').catch(() => undefined); await who.key('Digit1');
  if (friendOf === undefined) await who.shot(`${name}-lobby`);
  await who.key('KeyE'); await stage.sleep(1500); if (friendOf === undefined) await who.shot(`${name}-entrance`); await stage.sleep(1500); await who.key('KeyE');
  await who.until('below', 'window.__orchardOverworld.snapshot().rogueRun !== null'); await stage.sleep(1200); await who.settled(); return new Delver(stage, who);
}

export const DELVE_SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = {
  /** A run from the lobby to its end: `DELVE_ROOMS` rooms at most, a picture every `DELVE_FILMING` ms, `DELVE_WISH` names the doors one likes best. `DELVE_HEAL=0` with `DELVE_SWORD` and `DELVE_SKILL`: how somebody fares who starts out. */
  async delverun(stage) {
    const one = await goDown(stage, 'Dan'), wish = (process.env['DELVE_WISH'] ?? 'treasure,vein,puzzle,trap,elite,combat,recovery,shop,vault,boss,stair').split(',');
    const every = Number(process.env['DELVE_FILMING'] ?? 0), folder = join(stage.out, 'film-run'); let on = every > 0; if (on) await mkdir(folder, { recursive: true });
    const filmed = (async () => { for (let frame = 0; on; frame += 1) { const start = Date.now(); await one.who.page.screenshot({ path: join(folder, `${String(frame).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 80 }).catch(() => undefined); await stage.sleep(Math.max(0, every - (Date.now() - start))); } })();
    for (let room = 0; room < Number(process.env['DELVE_ROOMS'] ?? 12); room += 1) {
      await one.who.shot(`run-${String(room + 1).padStart(2, '0')}-a`); const goes = await one.room1(wish, process.env['DELVE_HEAL'] !== '0'); if (!goes) break;
    }
    await stage.sleep(1500); on = false; await filmed; await one.who.shot('run-end'); console.log(one.log.join('\n'));
  },
  /** Rooms to look at: `DELVE_LOOK=theme:kind:seed,…`; without it one fight of every ground. */
  async delvelook(stage) {
    const one = await goDown(stage, 'Lil'), rooms = (process.env['DELVE_LOOK'] ?? DELVE_THEMES.map(theme => `${theme}:combat:1`).join(',')).split(',').map(word => word.split(':') as [DelveTheme, DelveRoomKind, string]);
    await one.boon();
    for (const [theme, kind, seed] of rooms) {
      const number = kind === 'boss' ? 3 : 1; await one.who.lever('delve', `${theme}|${kind}|${seed}`, number); await stage.sleep(1800); await one.who.settled(); await one.who.look(Number(process.env['DELVE_ZOOM'] ?? 3)); await one.who.lever('heal');
      if ((await one.see()).run?.phase === 'reward') await one.boon();
      if (process.env['DELVE_USE'] !== undefined) { const { now } = one.room(await one.see()); for (const fixture of now?.layout.fixtures ?? []) if (process.env['DELVE_USE'].split(',').includes(fixture.kind)) { await one.use(fixture.id); await stage.sleep(400); await one.who.shot(`use-${theme}-${kind}-${fixture.id}`); const seen = await one.see(); one.log.push(`${fixture.kind} ${fixture.id}: marks ${seen.run?.marks} finds ${JSON.stringify(seen.finds)} keys ${seen.keys} health ${seen.health}`); } }
      if (process.env['DELVE_SOLVE'] === '1') { await one.solve(); const { now } = one.room(await one.see()); one.log.push(`${theme} ${seed} ${now?.layout.puzzle}: ${now !== null && delveSolved(now.layout, now.marks) ? 'solved' : 'not solved'}`); }
      if (process.env['DELVE_CLEAR'] === '1') await one.fight(60_000); if ((await one.see()).run?.phase === 'reward') await one.boon();
      const { now } = one.room(await one.see()); if (now !== null && process.env['DELVE_AT'] === undefined) await one.walk((x, y) => Math.abs(x - 16) <= 2 && Math.abs(y - 15) <= 1, 8_000);
      await stage.sleep(400); await one.who.shot(`look-${theme}-${kind}-${seed}`);
    }
    console.log(one.log.join('\n'));
  },
  /** The lobby above the Delve, once everything is loaded: by the way down, and in the middle. */
  async delvelobby(stage) {
    const who = await stage.join(`Lob${tag}`); await who.look(Number(process.env['DELVE_ZOOM'] ?? 2)); await who.lever('space', 'space:delve_lobby', 12, 12); await stage.sleep(12_000); await who.settled(); await who.shot('lobby-middle');
    await who.lever('space', 'space:delve_lobby', 12, 8); await stage.sleep(4_000); await who.shot('lobby-way-down');
  },
  /** Three friends: they fight together, one goes home by the rope or loses the connection, and the others go on. */
  async delvefriends(stage) {
    const ann = await goDown(stage, 'Ann'), bo = await goDown(stage, 'Bo', 'gold_sword', ann, 11), cy = await goDown(stage, 'Cy', 'gold_sword', ann, 13), all = [ann, bo, cy];
    await ann.who.shot('friends-fire'); await Promise.all(all.map(one => one.boon()));
    for (const [theme, kind, number] of [['roots', 'combat', 1], ['ice', 'elite', 5], ['drowned', 'boss', 7]] as const) {
      await ann.who.lever('delve', `${theme}|${kind}|3`, number); await stage.sleep(2500); await Promise.all(all.map(one => one.who.settled()));
      const fights = all.map(one => one.fight(90_000)); await stage.sleep(4000); await ann.who.shot(`friends-${theme}-${kind}`); await Promise.all(fights); await Promise.all(all.map(one => one.boon()));
      ann.log.push(`${theme}/${kind}: ${(await Promise.all(all.map(async one => `${one.who.name} ${(await one.see()).finds.map(f => `${f.itemKind} ${f.secured}+${f.loose}`).join(',')}`))).join(' | ')}`);
    }
    const home = (await cy.see()).exits.find(exit => exit.destinationKind === 'home');
    if (home !== undefined) { await cy.walk((x, y) => Math.abs(x - home.tileX) <= 1 && y >= home.tileY && y <= home.tileY + 1); await cy.who.shot('friends-stair'); await cy.who.key('KeyE'); await stage.sleep(2500); await cy.who.shot('friends-home'); }
    ann.log.push(`Cy is at ${JSON.stringify(cy.who.at())}, the run of the others is ${(await ann.see()).run === null ? 'over' : 'on'}`);
    await bo.who.page.close(); await stage.sleep(1500); await ann.room1(['stair', 'combat']); await ann.who.shot('friends-alone');
    ann.log.push(`Bo is gone, Ann stands in room ${((await ann.see()).run?.roomNumber ?? -1) + 1}`); console.log(ann.log.join('\n'));
  },
  /** A strip of pictures of one room, for a film: `DELVE_FILM=theme:kind:seed:frames:ms`. */
  async delvefilm(stage) {
    const [theme = 'dungeon', kind = 'trap', seed = '1', frames = '40', step = '100'] = (process.env['DELVE_FILM'] ?? '').split(':'), one = await goDown(stage, 'Fil'); await one.boon();
    await one.who.lever('delve', `${theme}|${kind}|${seed}`, 1); await stage.sleep(1800); await one.who.settled(); await one.who.look(3);
    const folder = join(stage.out, `film-${theme}-${kind}-${seed}`); await mkdir(folder, { recursive: true });
    let on = true; const played = one.room1(['stair', 'boss', 'combat']).finally(() => { on = false; });
    for (let frame = 0; frame < Number(frames) && on; frame += 1) { const start = Date.now(); await one.who.page.screenshot({ path: join(folder, `${String(frame).padStart(4, '0')}.png`) }); await stage.sleep(Math.max(0, Number(step) - (Date.now() - start))); }
    await played; console.log(one.log.join('\n'));
  },
};
