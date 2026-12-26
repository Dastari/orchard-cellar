/**
 * Plays the Alchemy Bench in the disposable world of `willowharbour-village/world.sh`, never anywhere else, with the keys a
 * player has, and says how long the hands were busy.
 *   ALCHEMY_MAP=map.json npx tsx scripts/alchemy-play.ts <state directory> <lore file> [film|drink]
 * The lore is not in this repository. One batch is played without any notes and then one with them;
 * with `film` the pictures of the second go to <state directory>/film. With `drink` it reads and drinks instead.
 */
import { mkdirSync, readFileSync, globSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { activeSurvivalLandmarks, alchemyFromJson, AUTHORITY_TICKS_PER_DAY, bootstrapContentRegistry, dayProgressAtClockTime, EMPTY_ALCHEMY_DESK, EMPTY_ALCHEMY_KNOWN, parseAlchemyLore, parseMapDocumentV3, serializeMapDocumentV3, TOPSIDE_SPACE_ID, traitKey, TURN_TICKS, type AlchemyTrait, type AlchemyWay, type OwnAlchemy } from '@orchard/sim';
import { Identity } from 'spacetimedb';
import { assertSoakTarget } from './chunk-authority-live-rows.js';
import { OwnerWorld } from './chunk-runtime-browser-acceptance.js';

const [folder, loreFile, filming] = process.argv.slice(2);
if (folder === undefined || loreFile === undefined) throw new Error('usage: alchemy-play.ts <state directory> <lore file> [film|drink]');
const state = resolve(folder), target = JSON.parse(readFileSync(join(state, 'target.json'), 'utf8')) as { host: string; database: string; client: string };
assertSoakTarget(target);
const evidenceDir = join(state, 'evidence'), film = join(state, 'film'), shots = join(state, 'shots'); for (const path of [evidenceDir, film, shots]) mkdirSync(path, { recursive: true });
// Mixtures whose goods are not in this build yet are left out.
const all = parseAlchemyLore(JSON.parse(readFileSync(loreFile, 'utf8'))), items = bootstrapContentRegistry().items;
const lore = { ...all, mixtures: all.mixtures.filter(({ outputs, fine = [] }) => [...outputs, ...fine.map(({ itemKind }) => itemKind)].every((itemKind) => items.has(`item:${itemKind}`))) }, loreJson = JSON.stringify(lore);
const owner = await OwnerWorld.open({ host: target.host, database: target.database, tokenFile: join(state, 'owner-token'), onUrl: target.client, legacyUrl: target.client, chunkDir: join(state, 'chunks'), evidenceDir } as Parameters<typeof OwnerWorld.open>[0]);
// A fresh world has no ground: somebody without a map waits for ever. Any map document of the main world will do.
const mapFile = process.env['ALCHEMY_MAP'];
if (mapFile !== undefined && owner.mapRow() === null) {
  const { revision } = await owner.publishMap(serializeMapDocumentV3(parseMapDocumentV3(readFileSync(mapFile, 'utf8'), activeSurvivalLandmarks(bootstrapContentRegistry(), TOPSIDE_SPACE_ID))));
  await promisify(execFile)(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/world-chunks-publish.ts', 'install', '--host', target.host, '--database', target.database, '--origin', target.client, '--chunk-dir', join(state, 'chunks')],
    { env: { ...process.env, WORLD_CHUNKS_TOKEN_FILE: join(state, 'owner-token') }, maxBuffer: 1 << 26 });
  await owner.setChunkAuthority('on'); console.log('the ground is there, revision', revision);
}
const reducers = owner.world.connection.reducers, sleep = (ms: number) => new Promise((done) => setTimeout(done, ms)), say = (...words: unknown[]) => { console.log(...words); };
await reducers.upsertAlchemyLore({ loreJson }); say(lore.mixtures.length, 'of', all.mixtures.length, 'mixtures are in the world');
await reducers.setWorldTime({ calendarTick: BigInt(Math.round((3 + dayProgressAtClockTime(11)) * AUTHORITY_TICKS_PER_DAY)) });

/* eslint-disable @typescript-eslint/no-explicit-any -- playwright-core comes from outside the workspace */
const { chromium } = await import(join(globSync(join(homedir(), '.npm/_npx/*/node_modules/playwright-core'))[0]!, 'index.mjs')) as any;
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
await context.addInitScript(`globalThis.__name = value => value; globalThis.__s4gChunkAuthority = 'on'; globalThis.__s4gGateFix = true; sessionStorage.setItem('orchard:camp:in-world', '1');`);
const page = await context.newPage(), errors: string[] = [];
/* eslint-enable @typescript-eslint/no-explicit-any */
page.on('pageerror', (error: Error) => errors.push(error.message));
page.on('console', (line: { type(): string; text(): string }) => { if (line.type() === 'error' && !errors.includes(line.text())) errors.push(line.text()); });
const name = `alchemy${Array.from({ length: 6 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('')}`;
await page.goto(`${target.client}/?slot=${name}`, { waitUntil: 'domcontentloaded' });
async function until<T>(what: string, read: () => Promise<T | null | false>, ms = 30_000): Promise<T> {
  for (const end = Date.now() + ms; ; await sleep(120)) { const value = await read(); if (value !== null && value !== false) return value; if (Date.now() > end) { await page.screenshot({ path: join(shots, 'stuck.png') }); throw new Error(`waited too long: ${what}`); } }
}
const look = async () => await page.evaluate(`(() => { const o = window.__orchardOverworld, s = o?.snapshot(), p = o?.predictedPosition(); return !p || !s?.identityHex || s.characterProfile?.nameChosen !== true ? null : { id: s.identityHex, x: Math.floor(p.x / 256), y: Math.floor(p.y / 256) }; })()`) as { id: string; x: number; y: number } | null;
const me = await until('playing', look, 180_000); await sleep(2500); await page.keyboard.press('Escape'); await page.evaluate('window.__orchardOverworld.openWindow(null)'); say('in the world at', me.x, me.y);
async function preview(clientMutationId: string) { return until(`a preview for ${clientMutationId}`, async () => [...owner.db.ownAdminMutationPreviews.iter()].find((row) => row.clientMutationId === clientMutationId) ?? null, 8000); }
async function give(itemKind: string, quantity: number) {
  for (let attempt = 1; ; attempt++) {
    const clientMutationId = `alchemy-${itemKind}-${Date.now()}`, common = { identity: Identity.fromString(me.id), reason: 'alchemy play test', clientMutationId, stacks: [{ itemKind, quantity, durability: undefined }] };
    try {
      const { version } = JSON.parse(await owner.world.connection.procedures.adminPlayerInventory({ identity: me.id })) as { version: string };
      await reducers.adminGiveItems({ ...common, dryRun: true, expectedBaseVersion: version, previewFingerprint: undefined }); const seen = await preview(clientMutationId);
      await reducers.adminGiveItems({ ...common, dryRun: false, expectedBaseVersion: seen.baseVersion, previewFingerprint: seen.fingerprint }); return;
    } catch (error) { if (attempt > 8 || !String(error).includes('admin_preview_stale')) throw error; }
  }
}
// What a beginner makes first: the first mixture everybody knows, with the cheapest goods that give it.
const mixture = lore.mixtures.find(({ first }) => first === true) ?? lore.mixtures[0]!, wayFor = (property: string, not = '') => Object.entries(lore.traits).find(([key, trait]) => trait.property === property && key.split(':')[0] !== not)![0].split(':') as [string, AlchemyWay];
const first = wayFor(mixture.pair[0]), second = wayFor(mixture.pair[1], first[0]);
for (const [itemKind, quantity] of [[first[0], 99], [second[0], 99], ['water', 6], ['glass_tube', 20]] as const) await give(itemKind, quantity); say('the bag is packed');
let bench = false; for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-2, 0], [1, -1]] as const) {
  if (bench) break; const clientMutationId = `alchemy-bench-${dx}-${dy}-${Date.now()}`, common = { reason: 'alchemy play test', clientMutationId, definitionId: 'object:alchemy_bench', spaceId: 0, tileX: me.x + dx, tileY: me.y + dy, stateJson: undefined, owner: undefined };
  try { await reducers.adminSpawnEntity({ ...common, dryRun: true, expectedBaseVersion: '', previewFingerprint: undefined }); const seen = await preview(clientMutationId); await reducers.adminSpawnEntity({ ...common, dryRun: false, expectedBaseVersion: seen.baseVersion, previewFingerprint: seen.fingerprint }); bench = true; } catch (error) { say('no bench at', dx, dy, String(error).slice(0, 90)); }
}
if (!bench) throw new Error('no room for a bench');
await sleep(1500); await page.screenshot({ path: join(shots, 'bench.png') });
await until('the bench opens', async () => { if (await page.evaluate('window.__orchardOverworld.uiWindow()') === 'bench') return true; await page.keyboard.press('KeyE'); await sleep(900); return false; }, 20_000);
await page.screenshot({ path: join(shots, 'choosing.png') });

const own = async (): Promise<OwnAlchemy> => alchemyFromJson<OwnAlchemy>(await page.evaluate('window.__orchardOverworld.alchemyStatus()') as string ?? '', { desk: EMPTY_ALCHEMY_DESK, known: EMPTY_ALCHEMY_KNOWN, forgiven: [] });
/** Somebody who has done it a few times: a press every 0.42 seconds, and a second to look at each new step. */
const PRESS = 420, LOOK = 1000;
const press = async (key: string, wait = PRESS) => { await page.keyboard.press(key); await sleep(wait); };
/** Places in the window, in its own pixels from the middle of the screen (see the sheet `alchemy-try`). */
const ZOOM = Number(process.env['ALCHEMY_ZOOM'] ?? 2), WAYS: readonly AlchemyWay[] = ['ground', 'heated', 'distilled'], AT = { try: [-137, -98], known: [-120, -81], begin: [112, 107], jar: 74, jars: [60, 41, 50, 70] } as const;
const click = async (x: number, y: number) => { const { width, height } = page.viewportSize()!; await page.mouse.move(width / 2 + x * ZOOM, height / 2 + y * ZOOM); await sleep(250); await page.mouse.click(width / 2 + x * ZOOM, height / 2 + y * ZOOM); await sleep(450); };
/** The first time one lays two goods on the bench to see what comes; later one takes the mixture from the list. */
async function begin(known: boolean): Promise<void> {
  if (known) await click(...AT.known);
  else {
    await click(...AT.try); await click(-170, 61); await click(-138, 61);
    for (const [row, way] of [[0, first[1]], [1, second[1]]] as const) await click(2 + WAYS.indexOf(way) * 72, row === 0 ? -31 : 25);
  }
  await sleep(700); await page.screenshot({ path: join(shots, known ? 'begin-known.png' : 'begin-unknown.png') }); await click(...AT.begin);
}
/** Plays the work in hand to its end. Without notes the hands go by the lore all the same, as somebody would who was told. */
async function play(label: string): Promise<void> {
  const at = Date.now(), marks: string[] = []; let last = ''; const trait = (goods: { readonly itemKind: string; readonly way: AlchemyWay }): AlchemyTrait => lore.traits[traitKey(goods.itemKind, goods.way)]!;
  const middle = ({ from, to }: { readonly from: number; readonly to: number }) => (from + to) / 2;
  for (;;) {
    const { desk } = await own(), { work } = desk; if (work === null) { marks.push(`${((Date.now() - at) / 1000).toFixed(1)} s in the jar`); break; }
    if (work.step !== last) { last = work.step; if (!rolling) await page.screenshot({ path: join(shots, `${last}.png`) }); marks.push(`${((Date.now() - at) / 1000).toFixed(1)} s ${last}`); await sleep(LOOK); }
    if (work.step === 'grind') { const goods = work.goods[work.at], need = Math.round(middle(trait(goods).grain!) / 90); for (let k = Math.round(goods.grain / 90); k < need; k++) await press('Space'); await sleep(250); await press('KeyE', 600); }
    else if (work.step === 'heat') {
      const pot = work.goods.map((goods, index) => ({ goods, index, trait: trait(goods) })).filter(({ goods }) => goods.way === 'heated').sort((a, b) => b.trait.turns! - a.trait.turns!), started = Date.now();
      await press(`Digit${pot[0]!.index + 1}`); let level = 0, spent = 0, before = Date.now(), pumped = -1n, second_ = pot.length < 2;
      for (;;) {
        const now = Date.now(); level = Math.max(0, level - (now - before) / 50 * 2); const { heat } = pot[0]!.trait; if (level >= heat!.from && level <= heat!.to) spent += (now - before) / 50; before = now;
        const left = pot[0]!.trait.turns! * TURN_TICKS - spent; if (!second_ && left <= pot[1]!.trait.turns! * TURN_TICKS) { await page.keyboard.press(`Digit${pot[1]!.index + 1}`); second_ = true; }
        const live = (await own()).desk.work; if (live?.step !== 'heat') break;
        // The needle on the screen is the truth, not what the fingers remember.
        if (live.fireTick !== pumped) { pumped = live.fireTick; level = live.fire; }
        if (left < -30) { await press('KeyE', 600); break; } if (now - started > 90_000) throw new Error('the pot never got ready');
        if (level + 170 <= heat!.to - 10 && level < middle(heat!)) { await page.keyboard.press('Space'); level += 170; await sleep(PRESS); } else await sleep(120);
      }
    } else if (work.step === 'distil') { const heart = trait(work.goods[work.at]).heart!; await press('Space', 0); await sleep(heart.from / 5 * 50 + 150); await press('Space', 0); await sleep((heart.to - heart.from) / 5 * 50 - 350); await press('Space', 600); }
    else if (work.step === 'mix') { for (let k = Math.round(work.poured / 80); k < 7; k++) await press('Space'); await sleep(250); await press('KeyE', 900); marks.push(`${((Date.now() - at) / 1000).toFixed(1)} s in the vials`); break; }
  }
  say(label, marks.join(' · '), `| slips ${[...(await own()).desk.jars].flatMap(({ steps }) => steps).filter(({ clean }) => !clean).length}`);
}
/** While it is on, every picture Chrome paints goes to <state>/film with its time in milliseconds as its name. */
const cast = await context.newCDPSession(page); let rolling = false;
cast.on('Page.screencastFrame', ({ data, sessionId, metadata }: { data: string; sessionId: number; metadata: { timestamp: number } }) => {
  if (rolling) writeFileSync(join(film, `${Math.round(metadata.timestamp * 1000)}.jpg`), Buffer.from(data, 'base64')); void cast.send('Page.screencastFrameAck', { sessionId });
});
const roll = async (on: boolean) => { rolling = on; await cast.send(on ? 'Page.startScreencast' : 'Page.stopScreencast', on ? { format: 'jpeg', quality: 92 } : {}); };
async function whole(label: string, shoot = false): Promise<void> {
  if (shoot) { await roll(true); await sleep(1500); }
  await begin(label === 'known'); await until('the goods on the bench', async () => (await own()).desk.work !== null, 8000); await play(`${label}, first part:`);
  if (!shoot) await page.screenshot({ path: join(shots, `${label}-settling.png`) }); else { await sleep(1500); await roll(false); }
  say('waits for the jar, longer than its minute: the clock of a busy computer runs slow'); await sleep(88_000); if (shoot) { await roll(true); await sleep(1200); }
  await until('the jar in the hand', async () => { for (const y of AT.jars) { await click(AT.jar, y); if ((await own()).desk.work !== null) return true; } return false; }, 12_000); await play(`${label}, last part:`);
  if (shoot) { await sleep(2500); await roll(false); }
  await page.screenshot({ path: join(shots, `${label}-done.png`) }); const { known } = await own(); say(label, 'knows', Object.keys(known.traits).length, 'gifts;', 'clean:', known.mixtures.some(({ id, clean }) => id === mixture.id && clean));
}
type Facts = { readonly health: number; readonly mana: number; readonly cells: Readonly<Record<string, number>>; readonly slots: Readonly<Record<string, number>>; readonly effects: readonly string[] };
const facts = async () => await page.evaluate(`(() => { const s = window.__orchardOverworld.snapshot(), cells = {}, slots = {}; for (const c of s.playerCells.values()) if (c.quantity > 0) { cells[c.itemKind] = (cells[c.itemKind] ?? 0) + c.quantity; if (c.container === 'hotbar') slots[c.itemKind] = c.index; }
  return { health: s.stats?.healthCenti ?? -1, mana: s.stats?.manaCenti ?? -1, cells, slots, effects: [...s.effects].map(e => e.effectKind) }; })()`) as Facts;
/** Takes the item into the hand and uses it, as a player does. */
async function use(itemKind: string): Promise<Facts> {
  const before = await facts(), slot = before.slots[itemKind]; if (slot === undefined) throw new Error(`${itemKind} is not in the hotbar`);
  await press(`Digit${slot + 1}`, 900); await press('KeyF', 1800); const after = await facts();
  say(itemKind, `${before.cells[itemKind]} -> ${after.cells[itemKind] ?? 0}`, `health ${before.health} -> ${after.health}`, `mana ${before.mana} -> ${after.mana}`, after.effects.join(' ')); return after;
}
async function teleport(tileX: number, tileY: number): Promise<void> {
  const clientMutationId = `alchemy-walk-${Date.now()}`, common = { identity: Identity.fromString(me.id), reason: 'alchemy play test', clientMutationId, spaceId: 0, tileX, tileY };
  await reducers.adminTeleportPlayer({ ...common, dryRun: true, expectedBaseVersion: '', previewFingerprint: undefined }); const seen = await preview(clientMutationId);
  await reducers.adminTeleportPlayer({ ...common, dryRun: false, expectedBaseVersion: seen.baseVersion, previewFingerprint: seen.fingerprint });
}
/** Reads a leaflet, drinks potions that help and potions that would be lost, and looks at the herbalist's bench. */
async function drink(): Promise<void> {
  await page.evaluate('window.__orchardOverworld.openWindow(null)'); await sleep(600);
  for (const [index, itemKind] of ['clear_waters_book', 'health_potion_minor', 'mana_potion_minor', 'long_warming_potion_standard'].entries()) {
    const clientMutationId = `alchemy-slot-${index}-${Date.now()}`, { version } = JSON.parse(await owner.world.connection.procedures.adminPlayerInventory({ identity: me.id })) as { version: string };
    const common = { identity: Identity.fromString(me.id), reason: 'alchemy play test', clientMutationId, area: 'hotbar', index, stack: { itemKind, quantity: index === 0 ? 1 : 2, durability: undefined } };
    await reducers.adminSetSlot({ ...common, dryRun: true, expectedBaseVersion: version, previewFingerprint: undefined }); const seen = await preview(clientMutationId);
    await reducers.adminSetSlot({ ...common, dryRun: false, expectedBaseVersion: seen.baseVersion, previewFingerprint: seen.fingerprint });
  }
  await sleep(1500);
  const clientMutationId = `alchemy-hurt-${Date.now()}`, { version } = JSON.parse(await owner.world.connection.procedures.adminPlayerSnapshot({ identity: me.id })) as { version: string };
  const common = { identity: Identity.fromString(me.id), reason: 'alchemy play test', clientMutationId, patch: { healthCenti: 3_000, manaCenti: undefined, vigourCenti: undefined, hungerCenti: undefined } };
  await reducers.adminSetVitals({ ...common, dryRun: true, expectedBaseVersion: version, previewFingerprint: undefined }); const seen = await preview(clientMutationId);
  await reducers.adminSetVitals({ ...common, dryRun: false, expectedBaseVersion: seen.baseVersion, previewFingerprint: seen.fingerprint }); await sleep(1500);
  say('known before:', (await own()).known.mixtures.map(({ id }) => id).join(' ')); await use('clear_waters_book'); say('known after:', (await own()).known.mixtures.map(({ id }) => id).join(' '));
  
  await use('health_potion_minor'); await page.screenshot({ path: join(shots, 'drunk.png') }); say('at once again, which must keep it:'); await use('health_potion_minor'); await page.screenshot({ path: join(shots, 'too-soon.png') });
  await sleep(45_000); say('with full mana, which must keep it:'); await use('mana_potion_minor'); await use('long_warming_potion_standard'); await page.screenshot({ path: join(shots, 'warming.png') });
  for (const [x, y] of [[421, 536], [420, 533], [419, 534], [421, 533]] as const) { const there = await teleport(x, y).then(() => true, () => false); say('to', x, y, there); if (there) break; }
  await sleep(9000); await page.screenshot({ path: join(shots, 'herbalist.png') });
}
if (filming === 'drink') { try { await drink(); say('page errors:', errors.length, errors.slice(0, 5)); } finally { await browser.close(); owner.close(); } process.exit(process.exitCode ?? 0); }
try { await whole('unknown'); await whole('known', filming === 'film'); say('page errors:', errors.length, errors.slice(0, 5)); }
finally { await browser.close(); owner.close(); }
process.exit(process.exitCode ?? 0);
