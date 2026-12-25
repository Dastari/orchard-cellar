/**
 * Plays the village in the disposable world of `world.sh`, never anywhere else.
 *   npx tsx scripts/willowharbour-village/play.ts <state directory> <step...>
 * Steps: old (publish the map of apply/live-state.json) · seed (put things of a player on it) · rows (read all rows) ·
 *        new (publish candidate-delta.json as Studio does) · doors · walk · day · night · phone · phone-night · at:x,y ·
 *        rooms (into the houses of VILLAGE_ROOMS, `[{"space":"willow_inn","hour":12,"corners":[[16,24],[13,24]]}]`: through the door, along the corners, a picture at each that does not end in 0) ·
 *        with `"trade": true` it ends before the counter: talks to the keeper with E, opens the shop, buys its cheapest thing;
 *        with `"give": {"dough": 2}` the bag gets these things first; with `"use": ["KeyE", "Digit2", [800, 450]]` it presses the keys and clicks the points there, a picture after each ·
 *        with `"rest": true` it waits there until somebody eats, drinks, reads or rests, and takes a picture of it ·
 *        row (a boat in the harbour: in, tied up, ashore, aboard again, out, and into the northern basin and out)
 */
import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { globSync } from 'node:fs';
import { AUTHORITY_TICKS_PER_DAY, applyMapDocumentDelta, bootstrapContentRegistry, dayProgressAtClockTime, parseMapDocumentDelta, parseMapDocumentV3, activeSurvivalLandmarks, serializeMapDocumentV3, TOPSIDE_SPACE_ID } from '../../packages/sim/src/index.js';
import { Identity } from 'spacetimedb';
import { assertSoakTarget } from '../chunk-authority-live-rows.js';
import { OwnerWorld, type AcceptanceOptions } from '../chunk-runtime-browser-acceptance.js';
import { captureRowsSnapshot, createPlayPathfinder, WALK_STALL_TIMEOUT_MS } from './play-helpers.js';

const state = resolve(process.argv[2]!), steps = process.argv.slice(3), target = JSON.parse(readFileSync(join(state, 'target.json'), 'utf8')) as { host: string; database: string; client: string };
assertSoakTarget(target);
const maps = process.env.VILLAGE_MAPS ?? 'output/village/apply', shots = join(state, 'shots'); mkdirSync(shots, { recursive: true });
const options = { host: target.host, database: target.database, tokenFile: join(state, 'owner-token'), onUrl: target.client, legacyUrl: target.client, chunkDir: join(state, 'chunks'), evidenceDir: join(state, 'evidence') } as unknown as AcceptanceOptions;
mkdirSync(options.evidenceDir, { recursive: true });
const registry = bootstrapContentRegistry(), landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID), live = () => (JSON.parse(readFileSync(join(maps, 'live-state.json'), 'utf8')) as { mapRow: { documentJson: string } }).mapRow.documentJson;
const owner = await OwnerWorld.open(options), sleep = (ms: number) => new Promise(done => setTimeout(done, ms));
const say = (...words: unknown[]) => console.log(...words);

async function publish(documentJson: string) {
  const at = Date.now(), { revision, contentHash } = await owner.publishMap(documentJson); say(`map revision ${revision} (${contentHash}) after ${Date.now() - at} ms`);
  // The map went in with its chunks; the client reads them as files, so copy the published ones out of the database, as a release does.
  const { stdout } = await promisify(execFile)(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/world-chunks-publish.ts', 'install', '--host', options.host, '--database', options.database, '--origin', options.onUrl, '--chunk-dir', options.chunkDir],
    { env: { ...process.env, WORLD_CHUNKS_TOKEN_FILE: options.tokenFile }, maxBuffer: 1 << 26 }); say(stdout.trim().split('\n').slice(-3).join('\n'));
  await owner.setChunkAuthority('on'); say(`chunks installed after ${Date.now() - at} ms`);
}
async function spawn(definitionId: string, tileX: number, tileY: number) {
  const clientMutationId = `village-${definitionId.split(':')[1]}-${tileX}-${tileY}`, common = { reason: 'village play test', clientMutationId, definitionId, spaceId: 0, tileX, tileY, stateJson: undefined, owner: undefined };
  const reducers = owner.world.connection.reducers; await reducers.adminSpawnEntity({ ...common, dryRun: true, expectedBaseVersion: '', previewFingerprint: undefined }); await sleep(400);
  const preview = [...owner.db.ownAdminMutationPreviews.iter()].find(row => row.clientMutationId === clientMutationId); if (!preview) throw new Error(`no preview for ${clientMutationId}`);
  await reducers.adminSpawnEntity({ ...common, dryRun: false, expectedBaseVersion: preview.baseVersion, previewFingerprint: preview.fingerprint });
}
/** Puts things into the bag of a player, as the owner can. */
async function give(me: Awaited<ReturnType<typeof player>>, itemKind: string, quantity: number) {
  const id = (await me.look())!.id, identity = Identity.fromString(id), reducers = owner.world.connection.reducers;
  // The preview is out of date as soon as anything in the bag changes, so try again.
  for (let attempt = 1; ; attempt++) {
    const clientMutationId = `village-${itemKind}-${Date.now()}`, common = { identity, reason: 'village play test', clientMutationId, stacks: [{ itemKind, quantity, durability: undefined }] };
    try {
      const { version } = JSON.parse(await owner.world.connection.procedures.adminPlayerInventory({ identity: id })) as { version: string };
      await reducers.adminGiveItems({ ...common, dryRun: true, expectedBaseVersion: version, previewFingerprint: undefined });
      const preview = await me.until(`a preview for ${itemKind}`, async () => [...owner.db.ownAdminMutationPreviews.iter()].find(row => row.clientMutationId === clientMutationId) ?? null, 5000);
      await reducers.adminGiveItems({ ...common, dryRun: false, expectedBaseVersion: preview.baseVersion, previewFingerprint: preview.fingerprint }); break;
    } catch (error) { if (attempt > 8 || !String(error).includes('admin_preview_stale')) throw error; }
  }
}
/** Gives a player a Wooden Boat and lets them launch it onto the tile they look at, as in the game. */
async function launch(me: Awaited<ReturnType<typeof player>>, way: 'ArrowRight' | 'ArrowDown') {
  await give(me, 'boat', 1);
  const slot = await me.until('the boat in the hotbar', async () => { const at = await me.page.evaluate(`(() => { const cell = [...window.__orchardOverworld.snapshot().playerCells].find(c => c.container === 'hotbar' && c.itemKind === 'boat' && c.quantity > 0); return cell ? cell.index + 1 : 0; })()`) as number; return at; }, 10_000);
  await me.page.keyboard.press(`Digit${slot % 10}`); await sleep(500); await me.page.keyboard.press(way); await sleep(500); await me.page.keyboard.press('KeyF'); await sleep(1500);
}
/** Talks to the keeper over the counter as a player does, and buys the cheapest thing of the shop. */
async function buyAtTheCounter(me: Awaited<ReturnType<typeof player>>, name: string) {
  const state = async () => await me.page.evaluate(`(() => { const s = window.__orchardOverworld.snapshot(), talk = s.activeDialogue; return { bronze: Number(s.wallet?.balanceBronze ?? 0), dialogue: talk?.dialogueId ?? '', node: talk?.nodeId ?? '', held: [...s.playerCells].reduce((all, c) => ({ ...all, [c.itemKind]: (all[c.itemKind] ?? 0) + c.quantity }), {}) }; })()`) as { bronze: number; dialogue: string; node: string; held: Record<string, number> };
  const talk = await me.until('the keeper answers', async () => { let now = await state(); if (!now.dialogue) { await me.page.keyboard.press('KeyE'); await sleep(1200); now = await state(); } return now.dialogue ? now : null; }, 15_000);
  const dialogue = [...registry.dialogues.values()].find(row => row.id === talk.dialogue || row.id === `dialogue:${talk.dialogue}`)!, shop = dialogue.nodes.find(node => node.mode === 'shop')!, choice = dialogue.nodes.find(node => node.id === talk.node)!.choices.find(option => option.nextNodeId === shop.id)!;
  await me.page.evaluate(`window.__orchardOverworld.chooseDialogueOption(${JSON.stringify(choice.id)})`); await me.until('the shop opens', async () => (await state()).node === shop.id, 8000);
  await sleep(1200); await me.page.screenshot({ path: join(shots, `${name}-shop.png`) });
  const cheapest = registry.shops.get(dialogue.shop!)!.offers.map(offer => registry.items.get(offer.item)!).sort((a, b) => a.economy!.buy - b.economy!.buy)[0]!, kind = cheapest.id.slice('item:'.length), before = await state();
  await me.page.evaluate(`window.__orchardOverworld.buyMerchantItem(${JSON.stringify(kind)}, 1)`);
  await me.until(`one ${kind} in the bag`, async () => { const now = await state(); return (now.held[kind] ?? 0) === (before.held[kind] ?? 0) + 1 && now.bronze === before.bronze - cheapest.economy!.buy; }, 8000);
  await me.page.evaluate('window.__orchardOverworld.closeNpcDialogue()'); say('ok', name, talk.dialogue, `sold ${kind} for ${cheapest.economy!.buy}`);
}
const clock = async (hour: number) => { await owner.world.connection.reducers.setWorldTime({ calendarTick: BigInt(Math.round((3 + dayProgressAtClockTime(hour)) * AUTHORITY_TICKS_PER_DAY)) }); await owner.trySetWeather('clear'); };

/* eslint-disable @typescript-eslint/no-explicit-any -- playwright-core comes from outside the workspace */
async function player(kind: 'desktop' | 'phone', slot: string) {
  const { chromium } = await import(join(globSync(join(homedir(), '.npm/_npx/*/node_modules/playwright-core'))[0]!, 'index.mjs')) as any;
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
  const context = await browser.newContext(kind === 'phone' ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block' } : { viewport: { width: 1600, height: 900 }, serviceWorkers: 'block' });
  await context.addInitScript(`globalThis.__name = value => value; globalThis.__s4gChunkAuthority = 'on'; globalThis.__s4gGateFix = true; sessionStorage.setItem('orchard:camp:in-world', '1');`);
  const page = await context.newPage(), errors: string[] = []; page.on('pageerror', (error: Error) => errors.push(error.message)); page.on('console', (m: any) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  // Letters only and new each time: typed into the game instead, a name would press its keys (H hides all art, Q drops things).
  const name = `${slot.replace(/[^a-z]/gu, '').slice(0, 10)}${Array.from({ length: 6 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('')}`;
  await page.goto(`${target.client}/?slot=${name}`, { waitUntil: 'domcontentloaded' });
  const look = async (): Promise<{ id: string; spaceId: number; x: number; y: number; missing: number; pending: unknown } | null> => page.evaluate(`(() => { const o = window.__orchardOverworld; if (!o) return null; const s = o.snapshot(), p = o.predictedPosition(), hex = v => v?.toHexString?.() ?? String(v);
    const me = s.players?.find(q => hex(q.identity) === s.identityHex); if (!me || !p) return null; const c = o.diagnostics().chunks ?? {}; return { id: s.identityHex, spaceId: Number(me.spaceId), x: Number(p.x) / 256, y: Number(p.y) / 256, missing: c.collision?.missingChunks ?? 0, pending: c.runtime?.pendingRevision ?? null }; })()`).catch(() => null);
  const until = async <T>(what: string, read: () => Promise<T | null | false>, ms = 30_000): Promise<T> => { const end = Date.now() + ms; for (;;) { const value = await read(); if (value) return value; if (Date.now() > end) { await page.screenshot({ path: join(shots, 'failed.png') }); throw new Error(`${what}: ${JSON.stringify(await look())} ${errors.slice(-3).join(' | ')}`); } await sleep(100); } };
  const first = await until('playing', look, Number(process.env.VILLAGE_JOIN_MS ?? 90_000));
  // The game calls a new character as the slot in the address is called. Only a name it refuses opens the window for one, and then nothing here can play on.
  await until(`a character called ${name}`, async () => page.evaluate('window.__orchardOverworld.snapshot().characterProfile?.nameChosen === true'));
  await sleep(1500); await page.keyboard.press('Escape'); await page.evaluate('window.__orchardOverworld.openWindow(null)');
  const go = async (x: number, y: number) => {
    let refused = await owner.teleport(first.id, x, y);
    // The player of the step before may still stand there: their world lets them go a while after the browser is closed. And a preview is out of date as soon as anything about them changes.
    for (const end = Date.now() + 40_000; refused !== null && /admin_(?:position_blocked|preview_stale)/u.test(refused) && Date.now() < end; refused = await owner.teleport(first.id, x, y)) await sleep(1000);
    if (refused) throw new Error(`teleport ${x},${y}: ${refused}`); await until(`arrived ${x},${y}`, async () => { const at = await look(); return at && at.spaceId === 0 && Math.abs(at.x - x) < 1.5 && Math.abs(at.y - y) < 1.5 && at.missing === 0 ? at : null; }); };
  const shot = async (name: string, settle = 1500) => { await page.evaluate(`window.__orchardOverworld.setInterfaceHidden(${process.env.VILLAGE_SHOW_UI ? 'false' : 'true'})`); await sleep(settle); await page.screenshot({ path: join(shots, `${name}.png`) }); say('shot', name); await page.evaluate('window.__orchardOverworld.setInterfaceHidden(false)'); };
  return { page, look, until, go, shot, errors, close: () => browser.close() };
}

/** Streets as corner points; `walk` drives the keys along them the way a player would. */
let cachedPathfinder: ReturnType<typeof createPlayPathfinder> | null = null;
function path(from: [number, number], to: [number, number]): [number, number][] {
  cachedPathfinder ??= createPlayPathfinder(parseMapDocumentV3(readFileSync(join(maps, 'candidate-map.json'), 'utf8'), landmarks));
  return cachedPathfinder.path(from, to);
}
const STREETS: [string, [number, number]][] = process.env.VILLAGE_WAY ? JSON.parse(process.env.VILLAGE_WAY) as [string, [number, number]][] : [['quay', [204, 400]], ['square', [172, 404]], ['guild', [179, 384]], ['store', [191, 404]], ['smith', [187, 427]], ['furnisher', [164, 424]], ['carpenter', [149, 407]], ['river hut', [151, 379]], ['garden cottage', [123, 381]],
  ['river cottage', [123, 414]], ['orchard cottage', [112, 429]], ['farmhouse', [120, 441]], ['barn', [117, 456]], ['court', [148, 446]], ['main street', [160, 406]], ['inn', [165, 392]], ['standing stone', [167, 350]], ['piers', [214, 400]]];
const VIEWS: [string, [number, number]][] = process.env.VILLAGE_VIEWS ? JSON.parse(process.env.VILLAGE_VIEWS) as [string, [number, number]][] : [['square', [172, 404]], ['quay', [203, 401]], ['river-lanes', [131, 392]], ['river-hut', [151, 380]], ['river-cottage', [124, 414]], ['farmhouse', [121, 442]], ['workshops', [176, 416]], ['inn-garden', [164, 392]], ['shipyard', [196, 418]], ['farm-court', [146, 446]], ['standing-stone', [167, 350]], ['sawmill', [148, 396]]];

/** Runs in the page: holds the arrow of the way until the feet stand in the middle of the next corner tile. */
const DRIVE = ({ corners, slack = 0.06, stallMs = 15_000 }: { corners: [number, number][]; slack?: number; stallMs?: number }) => new Promise<string | null>(done => { let at = 0, held = '', best = Infinity, since = performance.now(), loose = false;
  const key = (type: string, code: string) => code && window.dispatchEvent(new KeyboardEvent(type, { code, key: code.slice(3).toLowerCase(), bubbles: true })), hold = (code: string) => { if (code === held) return; key('keyup', held); key('keydown', code); held = code; };
  const tick = () => { const p = (window as unknown as { __orchardOverworld: { predictedPosition(): { x: number; y: number } } }).__orchardOverworld.predictedPosition(), [x, y] = corners[at]!, dx = x + 0.5 - p.x / 256, dy = y + 0.88 - p.y / 256;
    // At a low frame rate one step is wider than the corner: after a second on the spot, near enough will do.
    loose ||= performance.now() - since > 1000; const near = loose ? Math.max(slack, 0.25) : slack;
    if (Math.abs(dx) < near && Math.abs(dy) < Math.max(near, 0.1)) { at++; best = Infinity; since = performance.now(); loose = false; if (at === corners.length) { hold(''); done(null); return; } requestAnimationFrame(tick); return; }
    const last = at > 0 ? corners[at - 1]! : null, sideways = last && last[0] === x ? Math.abs(dx) >= near : last ? Math.abs(dy) < Math.max(near, 0.1) : Math.abs(dx) >= near; hold(sideways ? dx > 0 ? 'KeyD' : 'KeyA' : dy > 0 ? 'KeyS' : 'KeyW');
    const far = Math.abs(dx) + Math.abs(dy); if (far < best - 0.05) { best = far; since = performance.now(); } if (performance.now() - since > stallMs) { hold(''); done(`before ${x},${y} at ${(p.x / 256).toFixed(2)},${(p.y / 256).toFixed(2)}`); return; } requestAnimationFrame(tick); }; tick(); });

for (const step of steps) {
  const began = Date.now();
  if (step === 'old') await publish(serializeMapDocumentV3(parseMapDocumentV3(live(), landmarks)));
  else if (step === 'new') await publish(applyMapDocumentDelta(parseMapDocumentV3(live(), landmarks), parseMapDocumentDelta(JSON.parse(readFileSync(join(maps, 'candidate-delta.json'), 'utf8')))));
  else if (step === 'seed') for (const [x, y] of JSON.parse(process.env.VILLAGE_CHESTS ?? '[[172,402],[150,379],[123,411],[166,360],[205,402]]') as [number, number][]) await spawn('object:chest', x, y).then(() => say('chest at', x, y), error => say('no chest at', x, y, String(error)));
  else if (step === 'rows') {
    const { tables, refused } = await captureRowsSnapshot({ host: target.host, database: target.database, tokenFile: options.tokenFile, outPath: join(state, 'rows.json') });
    for (const [table, rows] of Object.entries(tables)) say(`${table}: ${rows.length} rows`);
    if (refused.length > 0) say(`not readable with this token: ${refused.join(', ')}`);
  }
  else if (step === 'doors') { await clock(12); const me = await player('desktop', 'doors');
    const doors = [...registry.spaces.values()].flatMap(space => (space.portals ?? []).filter(p => p.toSpace === space.id && (process.env.VILLAGE_DOORS ? process.env.VILLAGE_DOORS.split(' ').includes(`${p.fromTileX},${p.fromTileY}`) : p.fromTileX >= 64 && p.fromTileX <= 223 && p.fromTileY >= 320 && p.fromTileY <= 479)).map(p => ({ space, x: p.fromTileX, y: p.fromTileY })));
    for (const { space, x, y } of doors) { try { await me.go(x, y + 1); await me.until('inside', async () => { await me.page.keyboard.press('KeyE'); await sleep(1200); const at = await me.look(); return at?.spaceId === space.spaceId; }, 15_000); await me.shot(`inside-${space.id.split(':')[1]}`, 1800);
      await me.page.keyboard.press('KeyE'); await me.until('outside', async () => { const at = await me.look(); return at?.spaceId === 0 && Math.abs(at.x - x) < 2 && Math.abs(at.y - y) < 3; }, 12_000); say('ok', space.name, `${x},${y}`); } catch (error) { say('FAULT', space.name, String(error)); process.exitCode = 1; } }
    say('page errors:', me.errors.length, me.errors.slice(0, 5)); await me.close(); }
  else if (step === 'rooms') { const me = await player('desktop', 'rooms');
    for (const { space: id, hour, corners, trade, rest, give: gifts, use } of JSON.parse(process.env.VILLAGE_ROOMS!) as { space: string; hour: number; corners: [number, number, 0?][]; trade?: boolean; rest?: boolean; give?: Record<string, number>; use?: (string | [number, number])[] }[]) { const space = registry.spaces.get(`space:${id}`)!, door = space.portals!.find(p => p.toSpace === space.id)!;
      try { await clock(hour); await me.go(door.fromTileX, door.fromTileY + 1); await me.until('inside', async () => { await me.page.keyboard.press('KeyE'); await sleep(1200); return (await me.look())?.spaceId === space.spaceId; }, 20_000);
        await sleep(Number(process.env.VILLAGE_SETTLE ?? 4000)); await me.shot(`${id}-${hour}-0`);
        for (const [index, to] of corners.entries()) { const at = (await me.look())!, stuck = await me.page.evaluate(DRIVE, { corners: [[at.x - 0.5, at.y - 0.88], [to[0], to[1]]], slack: 0.12, stallMs: WALK_STALL_TIMEOUT_MS }) as string | null; if (to[2] !== 0) await me.shot(`${id}-${hour}-${index + 1}`, 600); if (stuck) throw new Error(`stuck ${stuck}`); say('ok', id, `${hour}h`, to.join(',')); }
        for (const [kind, quantity] of Object.entries(gifts ?? {})) await give(me, kind, quantity);
        for (const [index, act] of (use ?? []).entries()) { if (typeof act === 'string') await me.page.keyboard.press(act); else await me.page.mouse.click(...act); await sleep(1500); await me.page.screenshot({ path: join(shots, `${id}-${hour}-use${index + 1}.png`) }); say('used', id, String(act), await me.page.evaluate(`window.__orchardOverworld.uiWindow()`)); }
        if (trade) await buyAtTheCounter(me, `${id}-${hour}`);
        if (rest) { const who = await me.until('somebody rests', async () => await me.page.evaluate(`[...window.__orchardOverworld.snapshot().npcs].filter(npc => npc.spaceId === ${space.spaceId} && npc.wanderDirection === 'break' && !npc.moving).map(npc => npc.displayName + ' ' + npc.residentAction).join(', ')`) as string, 240_000); await me.shot(`${id}-${hour}-rest`, 400); say('ok', id, `${hour}h`, 'rests:', who); }
      } catch (error) { say('FAULT', id, `${hour}h`, String(error)); process.exitCode = 1; } }
    say('page errors:', me.errors.length, me.errors.slice(0, 5)); await me.close(); }
  else if (step === 'walk') { await clock(12); const me = await player('desktop', 'walk'); let from = STREETS[0]![1], tiles = 0; await me.go(...from);
    for (const [name, to] of STREETS.slice(1)) { const end = path(from, to).at(-1)!; let stuck: string | null = null;
      // Somebody or a cart may stand in the way for a while: wait, then go on from there. What still blocks the third time is a fault.
      for (let turn = 0; turn < 3; turn += 1) { const way = path(from, end), corners = way.filter((p, i) => i === way.length - 1 || i > 0 && (way[i + 1]![0] - p[0] !== p[0] - way[i - 1]![0] || way[i + 1]![1] - p[1] !== p[1] - way[i - 1]![1]));
        stuck = await me.page.evaluate(DRIVE, { corners, stallMs: WALK_STALL_TIMEOUT_MS }) as string | null; if (!stuck) { tiles += way.length - 1; break; }
        say('held up on the way to', name, stuck); await me.page.screenshot({ path: join(shots, `held-up-${name.replaceAll(' ', '-')}-${turn}.png`) }); await sleep(12_000); const at = (await me.look())!; from = [Math.floor(at.x), Math.floor(at.y)]; }
      if (stuck) { say('FAULT', `stuck on the way to ${name}: ${stuck}`); process.exitCode = 1; for (const down of [0, 1, 2]) if (await me.go(end[0], end[1] + down).then(() => true, () => false)) break; } else say('walked to', name, `${end}`, tiles, 'tiles'); from = end; }
    say('page errors:', me.errors.length, me.errors.slice(0, 5)); await me.close(); }
  else if (step === 'day' || step === 'night' || step === 'phone' || step === 'phone-night') { await clock(/night/.test(step) ? 22 : 11); const me = await player(/phone/.test(step) ? 'phone' : 'desktop', step.replace('-', '')); for (const [name, at] of VIEWS) { await me.go(...at); await me.shot(`${step}-${name}`, 1800); } say('page errors:', me.errors.length, me.errors.slice(0, 5)); await me.close(); }
  else if (step === 'row') { await clock(12); const me = await player('desktop', 'row'), aboard = async () => await me.page.evaluate(`(() => { const s = window.__orchardOverworld.snapshot(), hex = v => v?.toHexString?.() ?? String(v); return [...s.npcs].some(n => n.kind === 'boat' && n.rider && hex(n.rider) === s.identityHex); })()`) as boolean;
    const drive = async (what: string, slack: number, ...corners: [number, number][]) => { const stuck = await me.page.evaluate(DRIVE, { corners, slack, stallMs: WALK_STALL_TIMEOUT_MS }) as string | null; if (stuck) { await me.shot('row-stuck'); throw new Error(`${what}: stuck ${stuck}`); } say('ok', what, corners.at(-1)!.join(',')); };
    const board = async (on: boolean, what: string) => { await me.until(what, async () => { if (await aboard() === on) return true; await me.page.keyboard.press('KeyE'); await sleep(1500); return await aboard() === on; }, 15_000); const at = (await me.look())!; say('ok', what, `${at.x.toFixed(1)},${at.y.toFixed(1)}`); return at; };
    await me.go(220, 394); await launch(me, 'ArrowRight'); await board(true, 'aboard at the head of the pier'); await drive('rowed in', 0.2, [226, 395], [226, 397], [218, 397]); await me.shot('row-tied-up');
    const ashore = await board(false, 'ashore'); if (Math.floor(ashore.y) > 395 || Math.floor(ashore.x) < 212) throw new Error(`landed at ${ashore.x},${ashore.y}, not on the pier`); await drive('walked on the pier', 0.06, [Math.floor(ashore.x), 394], [214, 394], [218, 394], [218, 395]); await me.shot('row-ashore');
    await board(true, 'aboard again'); await drive('rowed out', 0.2, [218, 397], [228, 397]); await drive('rowed into the northern basin', 0.2, [228, 389], [214, 389]); await me.shot('row-north'); await drive('rowed out of it', 0.2, [228, 389]); say('page errors:', me.errors.length, me.errors.slice(0, 5)); await me.close(); }
  else if (/^at:\d+,\d+$/u.test(step)) { const [x, y] = step.slice(3).split(',').map(Number) as [number, number], me = await player('desktop', `at${x}x${y}`); await me.go(x, y); await me.shot(step.replace(/\W/gu, '-'), 9000); await me.close(); }
  else throw new Error(`unknown step ${step}`);
  say(`${step}: ${((Date.now() - began) / 1000).toFixed(0)} s`);
}
owner.close(); process.exit(process.exitCode ?? 0);
