/* eslint-disable @typescript-eslint/no-explicit-any -- playwright-core is loaded at runtime from outside the workspace */
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { bootstrapContentRegistry } from '../packages/sim/src/index.js';
import { lodestoneNetwork, type Lodestone } from '../packages/sim/src/travel.js';
import { assertSoakTarget } from './chunk-authority-live-rows.js';
import { OwnerWorld, productionShapedDocumentJson, runPipeline, type AcceptanceOptions } from './chunk-runtime-browser-acceptance.js';
import { SCENES as TRAVEL_SCENES } from './travel-scenes.js';
import { DEVELOPER_SCENES } from './developer-mode-scenes.js';
import { DEVELOPER_LOOK_SCENES } from './developer-look-scenes.js';
import { CONTENT_ROWS_SCENES } from './content-rows-scenes.js';
import { SAILING_SCENES } from './sailing-scenes.js';
import { CROSSING_SCENES } from './crossing-scenes.js';
import { LAND_SCENES } from './large-lands/land-scenes.js';
import { DELVE_SCENES } from './delve-scenes.js';
import { FIGHT_SCENES } from './fight-scenes.js';
import { TOWN_LAW_SCENES } from './town-law-scenes.js';
import { PACE_SCENES } from './pace-scenes.js';
import { DECK_SCENES } from './deck-scenes.js';
import { SLOT_SCENES } from './slot-scenes.js';
import { WEATHER_SCENES } from './weather-scenes.js';
import { FOUND_RECIPE_SCENES } from './found-recipe-scenes.js';
import { QUIET_SCENES } from './quiet-scenes.js';
import { NEWCOMER_SCENES } from './newcomer-scenes.js';

/** Real clients in the disposable world of scripts/travel-world.sh. LOCAL WORLDS ONLY: the target is checked before anything else. */
const SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = { ...TRAVEL_SCENES, ...SLOT_SCENES, ...SAILING_SCENES, ...LAND_SCENES, ...CROSSING_SCENES, ...DEVELOPER_SCENES, ...DEVELOPER_LOOK_SCENES, ...DELVE_SCENES, ...CONTENT_ROWS_SCENES, ...FIGHT_SCENES, ...TOWN_LAW_SCENES, ...PACE_SCENES, ...DECK_SCENES, ...WEATHER_SCENES, ...QUIET_SCENES, ...FOUND_RECIPE_SCENES, ...NEWCOMER_SCENES };
const values = new Map<string, string>(), names: string[] = [];
for (let at = 2; at < process.argv.length; at += 1) { const word = process.argv[at]!; if (word.startsWith('--')) values.set(word, process.argv[at += 1] ?? ''); else names.push(word); }
const need = (flag: string): string => { const value = values.get(flag); if (!value) throw new Error(`missing ${flag}`); return value; };
const host = need('--host'), database = need('--database'), url = need('--url'), out = need('--out');
assertSoakTarget({ host, database });
if (!/^http:\/\/127\.0\.0\.1:\d+$/u.test(url) || /:(?:3000|5173)$/u.test(url)) throw new Error('url_must_be_a_local_preview');
const options: AcceptanceOptions = { host, database, tokenFile: need('--token-file'), legacyUrl: url, onUrl: url, chunkDir: need('--chunk-dir'), evidenceDir: out, playwrightModule: need('--playwright'),
  chromePath: '/usr/bin/google-chrome', limit: null, pixelThreshold: 24, maxDiffRatio: .002, steadyBudgetMiB: 24, rollbackDrill: null, skip: new Set() };
const sleep = (ms: number): Promise<void> => new Promise(done => setTimeout(done, ms));

const SCREENS = {
  desktop: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 },
  large: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
  tall: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
} as const;
export type Screen = keyof typeof SCREENS;

/** One person with a browser of their own. */
export class Traveller {
  identity = ''; readonly errors: string[] = [];
  private constructor(readonly name: string, readonly page: any, private readonly world: Stage) {}
  static async join(world: Stage, name: string, screen: Screen, origin = url, before?: (page: any) => Promise<void>): Promise<Traveller> {
    const context = await world.browser.newContext({ ...SCREENS[screen], serviceWorkers: 'block' });
    await context.addInitScript(`globalThis.__s4gChunkAuthority = 'on'; globalThis.__s4gGateFix = true; sessionStorage.setItem('orchard:camp:in-world', '1'); localStorage.setItem('orchard.gameplay.ship-steering', '${process.env['TRAVEL_SHIP_STEERING'] ?? 'true'}');`);
    const page = await context.newPage(), traveller = new Traveller(name, page, world);
    page.on('pageerror', (error: Error) => { traveller.errors.push(error.message); console.error(`[${name}] ${error.message}`); });
    await before?.(page); await page.goto(`${origin}/?slot=${name}`, { waitUntil: 'domcontentloaded' });
    await traveller.until('playing', `(() => { const o = window.__orchardOverworld; if (!o) return false; const s = o.snapshot(); return s.connected && s.identityHex && s.players.some(p => p.identity.toHexString() === s.identityHex) && o.diagnostics().chunks.readiness?.ready === true && document.querySelector('#loading-screen')?.hidden === true && o.connectionStatus().presentation === 'playing' && s.identityHex; })()`, 60_000);
    await sleep(700); await traveller.until('still-playing', `document.querySelector('#loading-screen')?.hidden === true && window.__orchardOverworld.connectionStatus().presentation === 'playing'`);
    traveller.identity = await page.evaluate('window.__orchardOverworld.snapshot().identityHex');
    return traveller;
  }
  async until(label: string, expression: string, ms = 15_000): Promise<unknown> {
    for (const end = Date.now() + ms; Date.now() < end;) { const value = await this.page.evaluate(expression).catch(() => false); if (value) return value; await sleep(60); }
    await this.shot(`stuck-${label}`); console.log(JSON.stringify(await this.status().catch(() => null)), JSON.stringify(await this.page.evaluate(`window.__orchardOverworld.diagnostics().chunks.readiness`).catch(() => null))); throw new Error(`${this.name}: ${label} took too long`);
  }
  at(): { spaceId: number; tileX: number; tileY: number } | null { return this.world.owner.position(this.identity); }
  async to(tileX: number, tileY: number): Promise<void> {
    const refused = await this.world.owner.teleport(this.identity, tileX, tileY); if (refused !== null) throw new Error(`${this.name} to ${tileX},${tileY}: ${refused}`);
    await sleep(250); await this.until('arrived', `window.__orchardOverworld.diagnostics().chunks.readiness?.ready === true && window.__orchardOverworld.connectionStatus().presentation === 'playing'`, 60_000); await sleep(500);
  }
  /** A lever of scripts/travel-world-levers.txt, which only the disposable module has. Pulled by the owner: a call without a name brings a new character into the world each time. */
  async lever(what: 'wreck' | 'shore-knockout' | 'crafting' | 'drawing' | 'quiet-place' | 'bag' | 'hotbar' | 'skill' | 'rested' | 'door' | 'blink' | 'spell' | 'home' | 'woken' | 'indoors' | 'space' | 'put' | 'restyle' | 'clear' | 'heal' | 'coins' | 'adrift' | 'delve' | 'party' | 'admin' | 'hunger' | 'pitches' | 'vigour' | 'ripen' | 'fire-out' | 'farm' | 'lure', kind = '', count = 0, slot = 0): Promise<void> {
    const answer = await fetch(`${host}/v1/database/${database}/call/lever`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${(await readFile(options.tokenFile, 'utf8')).trim()}` }, body: JSON.stringify([this.identity, what, kind, count, slot]) });
    if (!answer.ok) throw new Error(`lever ${what}: ${await answer.text()}`);
  }
  /** Hours of the day for this screen only; null gives the clock of the world back. */
  async light(hours: number | null): Promise<void> {
    await this.page.evaluate(`window.__orchardOverworld.setLightingPreview(${hours === null ? 'null' : JSON.stringify({ clockHours: hours, continuousDay: hours, lunarProgress: .25, lunarIllumination: .8, cloudCover: 0 })})`);
  }
  async look(zoom: number): Promise<void> { await this.page.evaluate(`window.__orchardOverworld.setWorldZoom(${zoom})`); await sleep(120); }
  async key(code: string, ms = 60): Promise<void> { await this.page.keyboard.down(code); await sleep(ms); await this.page.keyboard.up(code); }
  /** Until nothing covers the game, also when others have moved since. */
  async settled(): Promise<void> {
    await this.until('settled', `(() => { const o = window.__orchardOverworld, now = performance.now(), good = o.diagnostics().chunks.readiness?.ready === true && o.connectionStatus().presentation === 'playing'; if (!good) window.__good = undefined; else window.__good ??= now; return good && now - window.__good > 700; })()`, 60_000);
  }
  /** Points at a tile, counted from the one this traveller stands on, and clicks. */
  async point(tilesX: number, tilesY: number): Promise<void> {
    const { width, height } = this.page.viewportSize(), zoom: number = await this.page.evaluate('window.__orchardOverworld.diagnostics().worldZoom ?? 3');
    await this.page.mouse.move(width / 2 + tilesX * 16 * zoom, height / 2 + tilesY * 16 * zoom, { steps: 3 }); await sleep(80); await this.page.mouse.down(); await sleep(40); await this.page.mouse.up();
  }
  settle(ms: number): Promise<void> { return sleep(ms); }
  async shot(name: string): Promise<void> { await this.page.screenshot({ path: join(out, `${name}.png`) }); }
  async status(): Promise<any> { return this.page.evaluate('window.__orchardOverworld.travelStatus()'); }
  /** Wakes the stone beside this traveller and waits until it is awake. */
  async wakes(stone: string): Promise<void> {
    // A key that is pressed in the moment of an arrival can be lost, as for a player who then presses again.
    for (let presses = 1; ; presses += 1) { await this.key('KeyE'); await sleep(900); const { casts, stones } = await this.status(); if (casts.length > 0 || stones.includes(stone)) { if (presses > 1) console.log(`${this.name}: ${presses} presses`); break; } if (presses > 9) break; }
    await this.until(`wakes-${stone}`, `window.__orchardOverworld.travelStatus().stones.includes('${stone}')`); await sleep(400);
  }
  /** Pictures at the given moments (ms after now). */
  async film(name: string, moments: readonly number[]): Promise<void> {
    const start = Date.now(); for (const moment of moments) { const wait = start + moment - Date.now(); if (wait > 0) await sleep(wait); await this.shot(`${name}-${String(moment).padStart(5, '0')}`); }
  }
}
/** The world as a scene sees it. */
export class Stage {
  readonly travellers: Traveller[] = [];
  /** Test-world letters never go through public assets, screenshots or diagnostics. */
  async keepLetters(rows: string): Promise<void> {
    if (new URL(host).hostname !== '127.0.0.1') throw Error('letters need the local disposable world');
    const answer = await fetch(`${host}/v1/database/${database}/call/lever`, { method: 'POST', redirect: 'error',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${(await readFile(options.tokenFile, 'utf8')).trim()}` },
      body: JSON.stringify(['', 'quest-letters', rows, 0, 0]) });
    if (!answer.ok) throw Error('could not keep private letters');
  }
  readonly stones: ReadonlyMap<string, Lodestone> = lodestoneNetwork(bootstrapContentRegistry())!.byId;
  constructor(readonly owner: OwnerWorld, readonly browser: any) {}
  sleep = sleep; readonly url = url; readonly out = out; readonly chunkDir = options.chunkDir;
  async join(name: string, screen: Screen = 'desktop', origin?: string, before?: (page: any) => Promise<void>): Promise<Traveller> { const traveller = await Traveller.join(this, name, screen, origin, before); this.travellers.push(traveller); await this.owner.watchPosition(traveller.identity); return traveller; }
}

/** The made-up island, or the map document `TRAVEL_MAP` names. Its moved trees and rocks stay behind: they name rows only the world it came from has. */
async function islandJson(): Promise<string> {
  const file = process.env['TRAVEL_MAP']; if (file === undefined) return productionShapedDocumentJson();
  const document = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>; delete document['resourcePlacements']; return JSON.stringify(document);
}

async function main(): Promise<void> {
  await mkdir(out, { recursive: true });
  const owner = await OwnerWorld.open(options);
  try {
    if (names[0] === 'setup') {
      if (owner.mapRow() === null || process.env['TRAVEL_MAP_AGAIN'] === 'yes') { await owner.publishMap(await islandJson()); }
      await runPipeline(options, 'travel'); await owner.setChunkAuthority('on'); await owner.trySetWeather('clear'); console.log('The world is ready.'); return;
    }
    const { chromium } = createRequire(import.meta.url)(options.playwrightModule) as any;
    const browser = await chromium.launch({ executablePath: options.chromePath, headless: true, args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
    const stage = new Stage(owner, browser);
    try {
      for (const name of names) {
        const scene = SCENES[name]; if (scene === undefined) throw new Error(`no scene ${name}; there are ${Object.keys(SCENES).join(', ')}`);
        const start = Date.now(); await scene(stage); console.log(`${name}: ${((Date.now() - start) / 1000).toFixed(1)} s`);
      }
      const errors = stage.travellers.flatMap(one => one.errors); if (errors.length > 0) throw new Error(`errors on the page: ${errors.slice(0, 3).join(' | ')}`);
    } finally { await browser.close(); }
  } finally { owner.close(); }
}
main().then(() => process.exit(0), (error: unknown) => { console.error(error instanceof Error ? error.stack : error); process.exit(1); });
