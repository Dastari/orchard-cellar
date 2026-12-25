/**
 * Fights with every kind of weapon in the disposable world of `travel-world.sh`, never anywhere else, and films it. The state directory is the one of that world, with a target.json.
 *   npx tsx scripts/weapon-fight.ts <state directory> <weapon[:x,y] ...>
 * Each weapon: give it, stand at x,y (by default a meadow with a practice dummy), light, second, heavy, special. Stills go to <state>/film, every frame with its time and what was done when to <state>/film/<WEAPON_FILM>.
 */
import { globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { Identity } from 'spacetimedb';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '../packages/sim/src/index.js';
import { assertSoakTarget, connectWorld } from './chunk-authority-live-rows.js';
import { OwnerWorld, type AcceptanceOptions } from './chunk-runtime-browser-acceptance.js';

const state = resolve(process.argv[2]!), plans = process.argv.slice(3), target = JSON.parse(readFileSync(join(state, 'target.json'), 'utf8')) as { host: string; database: string; client: string }; assertSoakTarget(target);
const film = join(state, 'film'); mkdirSync(film, { recursive: true });
const options = { host: target.host, database: target.database, tokenFile: join(state, 'owner-token'), onUrl: target.client, legacyUrl: target.client, chunkDir: join(state, 'world-chunks'), evidenceDir: join(state, 'evidence') } as unknown as AcceptanceOptions; mkdirSync(options.evidenceDir, { recursive: true });
const owner = await OwnerWorld.open(options), admin = owner.world.connection.reducers, sleep = (ms: number): Promise<void> => new Promise(done => { setTimeout(done, ms); });
let turn = 0;
/** Every order of an administrator is asked for a preview first. */
async function order(what: string, run: (common: { reason: string; clientMutationId: string; dryRun: boolean; expectedBaseVersion: string; previewFingerprint: string | undefined }) => Promise<void>, base: () => Promise<string> = async () => ''): Promise<void> {
  for (let attempt = 1; ; attempt += 1) try {
    turn += 1; const clientMutationId = `weapons-${Date.now()}-${turn}`, common = { reason: 'weapon film', clientMutationId }; await run({ ...common, dryRun: true, expectedBaseVersion: await base(), previewFingerprint: undefined });
    let preview; for (let wait = 0; wait < 50 && !preview; wait += 1) { preview = [...owner.db.ownAdminMutationPreviews.iter()].find(row => row.clientMutationId === clientMutationId); if (!preview) await sleep(100); }
    if (!preview) throw new Error('no preview'); await run({ ...common, dryRun: false, expectedBaseVersion: preview.baseVersion, previewFingerprint: preview.fingerprint }); return;
  } catch (error) { if (attempt >= 6) throw new Error(`${what}: ${String(error)}`, { cause: error }); await sleep(300); }
}
/* eslint-disable @typescript-eslint/no-explicit-any -- playwright-core comes from outside the workspace */
const { chromium } = await import(join(globSync(join(homedir(), '.npm/_npx/*/node_modules/playwright-core'))[0]!, 'index.mjs')) as any;
const size = { width: 800, height: 450 }, browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const context = await browser.newContext({ viewport: size, serviceWorkers: 'block' });
await context.addInitScript(`globalThis.__name = value => value; globalThis.__s4gChunkAuthority = 'on'; globalThis.__s4gGateFix = true; sessionStorage.setItem('orchard:camp:in-world', '1');`);
const page = await context.newPage(), errors: string[] = []; page.on('pageerror', (error: Error) => errors.push(error.message));
// The frames as the browser shows them; a film program is not needed.
const reel = join(film, process.env.WEAPON_FILM ?? 'fight'), marks: { readonly at: number; readonly what: string }[] = []; mkdirSync(reel, { recursive: true });
const eye = await context.newCDPSession(page); let rolling = false;
eye.on('Page.screencastFrame', ({ data, sessionId, metadata }: { data: string; sessionId: number; metadata: { timestamp: number } }) => {
  if (rolling) writeFileSync(join(reel, `${Math.round(metadata.timestamp * 1000)}.png`), Buffer.from(data, 'base64')); void eye.send('Page.screencastFrameAck', { sessionId });
});
const mark = (what: string): void => { marks.push({ at: Date.now(), what }); writeFileSync(join(reel, 'marks.json'), JSON.stringify(marks)); };
await page.goto(`${target.client}/?slot=weapons`, { waitUntil: 'domcontentloaded' });
const until = async <T>(what: string, read: () => Promise<T | null | false>, ms = 60_000): Promise<T> => { const end = Date.now() + ms; for (;;) { const value = await read(); if (value) return value; if (Date.now() > end) { await page.screenshot({ path: join(film, 'timeout.png') }); throw new Error(`waited for ${what}; ${errors.slice(0, 3).join(' | ')}`); } await sleep(300); } };
const me = await until('the world', async () => await page.evaluate(`(() => { const o = window.__orchardOverworld, s = o?.snapshot(); return s && o.predictedPosition() && [...(s.players ?? [])].length ? s.identityHex : null; })()`) as string | null, 120_000), identity = Identity.fromString(me);
const named = `Fighter ${String.fromCharCode(65 + Date.now() % 26, 97 + Math.floor(Date.now() / 26) % 26)}`;
// The board that asks for the name comes when it comes; until the world knows the name one writes it again.
await until('the name', async () => {
  await sleep(1500); for (let i = 0; i < 24; i += 1) await page.keyboard.press('Backspace'); await page.keyboard.type(named, { delay: 30 }); await page.keyboard.press('Enter'); await sleep(2000);
  return await page.evaluate(`[...window.__orchardOverworld.snapshot().profiles].some(profile => profile.displayName === '${named}')`) as boolean;
});
const bag = async (): Promise<string> => (JSON.parse(await owner.world.connection.procedures.adminPlayerInventory({ identity: me })) as { version: string }).version;
const progress = async (): Promise<string> => { return (JSON.parse(await owner.world.connection.procedures.adminPlayerSnapshot({ identity: me })) as { version: string }).version; };
await admin.setWorldTime({ calendarTick: BigInt(Math.round((3 + dayProgressAtClockTime(Number(process.env.WEAPON_HOUR ?? 11))) * AUTHORITY_TICKS_PER_DAY)) }); await owner.trySetWeather('clear');
await order('combat level', common => admin.adminSetSkillLevel({ identity, ...common, track: 'combat', level: 30 }), progress).catch(error => { console.log(String(error)); });
await order('skill points', common => admin.adminGrantSkillPoints({ identity, ...common, track: 'combat', points: 20 }), progress).catch(error => { console.log(String(error)); });
// The skills are learned by the player, with the key the browser keeps.
const token = await page.evaluate(`Object.entries(localStorage).filter(([key]) => /token/i.test(key)).map(([, value]) => value)`) as string[]; let learned = false;
for (const one of token) try { const self = await connectWorld(target as never, one); if (self.identityHex === me) { for (const nodeId of ['combat_root', 'blade_training', 'battle_conditioning', 'weapon_arts']) await self.connection.reducers.purchaseSkillNode({ nodeId }).catch((error: unknown) => { console.log(nodeId, String(error)); }); learned = true; } self.connection.disconnect(); } catch (error) { console.log('token', String(error)); }
console.log('weapon arts', learned);
await page.evaluate(`window.__orchardOverworld.setInterfaceHidden(${process.env.WEAPON_HIDE_UI ? 'true' : 'false'})`);
await eye.send('Page.startScreencast', { format: 'png', maxWidth: size.width, maxHeight: size.height, everyNthFrame: 1 }); rolling = true;
let stood = '';
for (const plan of plans) {
  const [weapon, at = '172,402'] = plan.split(':') as [string, string?], [x, y] = at.split(',').map(Number) as [number, number], ranged = /bow|knife|sling/.test(weapon);
  const stacks = [{ itemKind: weapon, quantity: 1, durability: undefined }, ...(ranged ? [{ itemKind: weapon.includes('knife') ? 'throwing_knife' : weapon.includes('sling') ? 'stone' : 'arrow', quantity: 30, durability: undefined }] : [])];
  await order(`give ${weapon}`, common => admin.adminGiveItems({ identity, ...common, stacks }), bag);
  if (at !== stood) { const refused = await owner.teleport(me, x, y); if (refused) console.log('teleport', refused); stood = at; await sleep(4000); }
  const slot = await until(`${weapon} in the hotbar`, async () => await page.evaluate(`(() => { const cell = [...window.__orchardOverworld.snapshot().playerCells].find(c => c.container === 'hotbar' && c.itemKind === '${weapon}' && c.quantity > 0); return cell ? String(cell.index ?? cell.slot) : null; })()`) as string | null, 8000).catch(() => null);
  if (slot === null) { console.log(weapon, 'is not in the hotbar'); continue; }
  await page.evaluate(`window.__orchardOverworld.selectHotbar(${slot})`); await sleep(900); await page.keyboard.press('ArrowRight'); await sleep(200);
  mark(weapon);
  const shot = async (name: string): Promise<void> => { mark(`${weapon} ${name}`); await page.screenshot({ path: join(film, `${weapon}-${name}.png`) }); };
  if (process.env.WEAPON_ROUNDS && !ranged) {
    // A fight: turn to the nearest foe, mix the blows, rest when out of breath.
    for (let round = 0; round < Number(process.env.WEAPON_ROUNDS); round += 1) {
      const foe = await page.evaluate(`(() => { const o = window.__orchardOverworld, s = o.snapshot(), me = o.predictedPosition(); const near = [...s.npcs].filter(n => n.health > 0).map(n => ({ dx: n.x - me.x, dy: n.y - me.y, kind: n.kind ?? n.npcKind })).sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy))[0]; return near ? { ...near, vigour: s.stats?.vigourCenti ?? 0 } : null; })()`) as { dx: number; dy: number; kind: string; vigour: number } | null;
      if (foe === null) { await sleep(300); continue; }
      const key = Math.abs(foe.dx) > Math.abs(foe.dy) ? foe.dx > 0 ? 'ArrowRight' : 'ArrowLeft' : foe.dy > 0 ? 'ArrowDown' : 'ArrowUp', away = Math.hypot(foe.dx, foe.dy) / 256;
      await page.keyboard.down(key); await sleep(away > 1.6 ? Math.min(500, away * 90) : 40); await page.keyboard.up(key);
      if (foe.vigour < 3000) { await sleep(1500); continue; }
      if (round % 5 === 4) { await page.keyboard.press('KeyR'); await sleep(700); continue; }
      if (away > 2.6) continue;
      mark(`${weapon} round ${round}`);
      if (round % 4 === 3) { await page.keyboard.press('KeyY'); await sleep(900); } else if (round % 4 === 2) { await page.keyboard.down('KeyF'); await sleep(1000); await page.keyboard.up('KeyF'); await sleep(500); } else { await page.keyboard.press('KeyF'); await sleep(420); }
    }
  } else if (ranged) {
    for (const special of [false, true]) { await page.mouse.move(560, 215); await page.mouse.down(); await sleep(300); if (special) await page.keyboard.press('KeyY'); await sleep(1900); await shot(special ? 'special-drawn' : 'drawn'); await page.mouse.up(); await shot(special ? 'special-shot' : 'shot'); await sleep(900); }
  } else {
    await page.keyboard.press('KeyF'); await shot('light'); await sleep(220); await page.keyboard.press('KeyF'); await shot('second'); await sleep(900);
    await page.keyboard.down('KeyF'); await sleep(1100); await shot('heavy-held'); await page.keyboard.up('KeyF'); await shot('heavy'); await sleep(1100);
    await page.keyboard.press('KeyY'); await sleep(250); await shot('special'); await sleep(1300);
  }
  console.log(weapon, await page.evaluate(`(() => { const s = window.__orchardOverworld.snapshot(); return JSON.stringify({ vigour: s.stats?.vigourCenti, health: s.stats?.healthCenti, targets: [...(s.combatTargets?.values?.() ?? [])].slice(0, 3).map(t => ({ kind: t.kind ?? t.targetKind, health: t.healthCenti ?? t.health })) }); })()`));
}
mark('end'); await eye.send('Page.stopScreencast'); await context.close(); await browser.close();
writeFileSync(join(film, 'errors.json'), JSON.stringify(errors, null, 1)); console.log('page errors', errors.length, errors.slice(0, 3)); owner.close(); process.exit(0);
