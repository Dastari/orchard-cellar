/* eslint-disable @typescript-eslint/no-explicit-any -- definitions are read by path, playwright is loaded at runtime */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { bootstrapContentDefinitions } from '../packages/sim/src/index.js';
import { Editor } from './developer-mode-scenes.js';
import { MAX_CONTENT_DELETES_PER_PUBLISH, MAX_CONTENT_UPSERTS_PER_PUBLISH } from '../packages/world/src/content/contracts.js';
import type { Stage, Traveller } from './travel-connected.js';

/** The rows of the content are only asked for by need (`subscribeContentRows` in the client). These scenes look at the two moments
 * in which somebody could be without them: F4 straight after an arrival, and an arrival while content is being published. */
const look = 'window.__orchardOverworld.developer()';
/** The own player stands in a world that can be seen; the camp before it does not count. */
const seen = `(() => { const o = window.__orchardOverworld; if (!o || document.querySelector('#loading-screen')?.hidden !== true || o.connectionStatus().presentation !== 'playing') return false;
  const now = o.snapshot(); return now.connected && !!now.identityHex && now.players.some(one => one.identity.toHexString() === now.identityHex) && o.diagnostics().chunks.readiness?.ready === true; })()`;
/** The game knows that this player may edit, whether or not there is anything to see yet. */
const mayEdit = `(() => { const now = window.__orchardOverworld?.snapshot(); return !!now?.connected && now.membership?.role === 'admin'; })()`;
/** Whether these words of the world are the rows of the content: many hundreds of items in one. The first byte says how it is packed. */
function areRows(words: unknown): boolean {
  if (!Buffer.isBuffer(words) || words.length < 50_000) return false;
  const inner = words.subarray(1), open = words[0] === 1 ? brotliDecompressSync(inner) : words[0] === 2 ? gunzipSync(inner) : inner;
  return open.toString('latin1').split('"kind":"item"').length > 500;
}

/** The game says "playing" before its first picture is drawn, which takes seconds on a computer without a graphics card, and
 * then the camp fades. A hand waits until the world is there: forty pictures in a row, over a second at least. */
const drawn = 'new Promise(done => { let pictures = 0; const begun = performance.now(), next = () => { pictures += 1; if (pictures > 40 && performance.now() - begun > 1200) done(true); else requestAnimationFrame(next); }; requestAnimationFrame(next); })';

interface Line { readonly rows: { came: number; given: number; bytes: number }[]; reload(): Promise<void>; release(): void }
/** From the next load of the page on, its line keeps the rows (and all that follows them) until `release` if `hold` is set, and is `askMs` slower towards the world. */
async function slowLine(page: any, slow: { readonly hold?: boolean; readonly askMs?: number }): Promise<Line> {
  const rows: { came: number; given: number; bytes: number }[] = [], open = new Set<any>(); let kept: (() => void)[] | null = null, hold = slow.hold === true;
  const release = (): void => { const all = kept ?? []; kept = null; hold = false; for (const act of all) act(); };
  await page.routeWebSocket(/./u, (line: any) => {
    const world = line.connectToServer(); open.add(world);
    const safe = (act: () => void) => (): void => { if (open.has(world)) try { act(); } catch { /* the page has gone */ } };
    line.onMessage((words: any) => { if (slow.askMs) setTimeout(safe(() => world.send(words)), slow.askMs); else safe(() => world.send(words))(); });
    world.onMessage((words: any) => {
      const give = safe(() => line.send(words));
      if (areRows(words)) { const row = { came: Date.now(), given: hold ? 0 : Date.now(), bytes: words.length }; rows.push(row); if (hold) (kept ??= []).push(() => { row.given = Date.now(); }); }
      if (kept) kept.push(give); else give();
    });
  });
  // A page that goes away closes its line; a line through a test does not notice that by itself.
  const reload = async (): Promise<void> => { rows.length = 0; kept = null; hold = slow.hold === true; for (const world of [...open]) { open.delete(world); await world.close(); } await page.reload({ waitUntil: 'domcontentloaded' }); };
  return { rows, release, reload };
}

export const CONTENT_ROWS_SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = {
  /** F4 in the first moment of an arrival: with the rows held back on the way (once, and three times in a row), and after a common reload. */
  async early(stage) {
    await stage.owner.world.connection.reducers.setDeveloperMode({ enabled: true });
    const tag = Date.now().toString(36).slice(-4), opened = `(${look})?.parts.some(part => part.id === 'studio.game')`;
    const once = async (name: string, presses: number): Promise<Record<string, unknown>> => {
      let line!: Line; const who = await stage.join(`${name}${tag}`, 'desktop', undefined, async page => { line = await slowLine(page, { hold: true }); }), ed = new Editor(who);
      await who.lever('admin'); await who.until('may edit', mayEdit); await who.page.waitForFunction(seen, undefined, { timeout: 60_000, polling: 'raf' }); await who.page.evaluate(drawn);
      const pressed = Date.now(); for (let press = 0; press < presses; press += 1) { await who.key('F4'); await who.settle(200); }
      await who.shot(`early-${name}-pressed`); const tooEarly = await who.page.evaluate(`${look} !== null`); await who.settle(2000 - (Date.now() - pressed));
      const asked = line.rows.length, given = Date.now(); line.release(); await who.until('opens by itself', opened, 20_000); const itself = Date.now() - given; await who.shot(`early-${name}-opened`);
      const back = await ed.back(); await stage.sleep(300); const again = await ed.open(false); await ed.back();
      return { name, presses, 'desk before the rows': tooEarly, 'rows held at the release': asked, 'opens by itself, ms after the release': itself, back, 'ms with the rows here': again.page };
    };
    // The world keeps somebody whose line broke for half a minute. That page is closed and may not stand in the way (BUG-240); a second open window may.
    const reloaded = async (): Promise<Record<string, unknown>> => {
      const who = await stage.join(`Again${tag}`), ed = new Editor(who); await who.lever('admin'); await who.until('may edit', mayEdit); await who.settle(3000);
      await who.page.reload({ waitUntil: 'domcontentloaded' }); await who.page.waitForFunction(`${seen} && ${mayEdit}`, undefined, { timeout: 60_000, polling: 'raf' });
      await who.page.evaluate(drawn); const from = Date.now(); await who.key('F4'); await who.settle(500); await who.shot('early-Again-pressed'); let presses = 1;
      while (!await who.page.evaluate(opened)) { if (Date.now() - from > 40_000) throw new Error('F4 after a reload'); await who.settle(1500); if (await who.page.evaluate(`${look} === null`)) { await who.key('F4'); presses += 1; } }
      const ms = Date.now() - from; await ed.back(); if (presses !== 1) throw new Error(`F4 after a reload took ${presses} presses`);
      const second = await who.page.context().newPage(); await second.goto(who.page.url(), { waitUntil: 'domcontentloaded' });
      await second.waitForFunction(seen, undefined, { timeout: 60_000, polling: 'raf' }); await who.settle(1000); await who.key('F4'); await who.settle(3000);
      if (await who.page.evaluate(`${look} !== null`)) throw new Error('F4 opened beside a second open window');
      await second.close(); await who.settle(1500); const shut = Date.now(); await who.key('F4'); await who.until('opens once the second window is shut', opened, 20_000); const alone = Date.now() - shut; await ed.back();
      return { name: 'after a reload', 'desk, ms after the first press': ms, 'desk, ms once a second window is shut': alone };
    };
    const told = await Promise.all([once('Once', 1), once('Thrice', 3), reloaded()]);
    for (const row of told) console.log(JSON.stringify(row)); await writeFile(join(stage.out, 'content-early.json'), JSON.stringify(told, null, 1));
  },
  /** A price changes again and again while one plays, two arrive for the first time, and one comes back on a slow line who holds an older content. */
  async publishing(stage) {
    const { connection } = stage.owner.world, vera = await stage.join('PubVera'), old = await stage.join('PubOld');
    await new Promise<void>((done, fail) => { connection.subscriptionBuilder().onApplied(() => done()).onError(() => fail(new Error('content_head'))).subscribe(['SELECT * FROM content_head']); });
    const head = (): any => [...(connection.db as any).contentHead.iter()].find((row: any) => row.packId === 'live');
    const item = bootstrapContentDefinitions().find(entry => entry.kind === 'item' && (entry as any).economy?.buy > 0 && (entry as any).retired !== true) as any;
    const start = Number(head().revision); let price = item.economy.buy as number, going = true, worst = 0;
    const publish = async (to = price + 1): Promise<void> => {
      price = to; const sent = Date.now(), next = { ...item, economy: { ...item.economy, buy: price } };
      await connection.reducers.publishContentChangeSet({ packId: 'live', expectedRevision: head().revision, clientMutationId: `content-rows-${head().revision}-${price}`, upserts: JSON.stringify([{ id: item.id, kind: 'item', json: JSON.stringify(next) }]), deletes: '[]', note: 'A price, for a look' });
      worst = Math.max(worst, Date.now() - sent);
    };
    await publish(); console.log(`one publish: ${worst} ms`);
    const publishing = (async () => { while (going) { await publish(); await stage.sleep(120); } })();
    const known = `(() => { const o = window.__orchardOverworld, { content } = o.snapshot(); return { revision: Number(content.head?.revision), status: content.status, source: content.source, issues: content.issues.slice(0, 3), price: content.registry.definitions.get(${JSON.stringify(item.id)}).economy.buy, playing: ${seen} }; })()`;
    const came: Record<string, unknown>[] = [], tell = (row: Record<string, unknown>): void => { came.push(row); console.log(JSON.stringify(row)); };
    const arrived: Traveller[] = [vera, old];
    try {
      const line = await slowLine(old.page, { askMs: 300 });
      const arrival = async (who: string, come: () => Promise<Traveller>): Promise<void> => {
        const begun = Date.now(), from = Number(head().revision), one = await come();
        tell({ who, ms: Date.now() - begun, 'published meanwhile': Number(head().revision) - from, ...await one.page.evaluate(known) });
      };
      await Promise.all([
        // The same person again, whose browser holds what was live a moment ago.
        arrival('back, on a line of 300 ms', async () => { await line.reload(); await old.until('back in the world', seen, 40_000); return old; }),
        ...['PubNewA', 'PubNewB'].map(name => arrival('new', async () => { const one = await stage.join(name); arrived.push(one); return one; })),
      ]);
    } finally { going = false; await publishing; }
    const last = Number(head().revision), all: Record<string, unknown>[] = [];
    for (const one of arrived) {
      await one.until('the last price', `(() => { const now = ${known}; return now.revision === ${last} && now.price === ${price} && now.status === 'ready' && now.playing; })()`, 20_000);
      all.push({ name: one.name, ...await one.page.evaluate(known) });
    }
    // The world goes back to the content the game itself carries, which nobody has to ask for.
    await publish(item.economy.buy as number);
    const told = { published: last - start, 'slowest publish': worst, came, 'at the end': all };
    console.log(JSON.stringify({ published: told.published, 'slowest publish': worst, 'at the end': all })); await writeFile(join(stage.out, 'content-publishing.json'), JSON.stringify(told, null, 1));
  },

  /** All of the content in one publication, which is what a world without any of it would get: how long the one step takes, how long the world stands still for it, how fast the steps after it are, and what the host needs. `TRAVEL_HOST_PID`: the process of the host. */
  async whole(stage) {
    const { connection } = stage.owner.world, pid = process.env['TRAVEL_HOST_PID'], told: Record<string, unknown>[] = [];
    const memory = async (): Promise<Record<string, number>> => pid === undefined ? {} : Object.fromEntries([...(await readFile(`/proc/${pid}/status`, 'utf8')).matchAll(/^(VmRSS|VmHWM):\s+(\d+) kB/gmu)].map(([, name, kb]) => [name === 'VmRSS' ? 'MB now' : 'MB at most', Math.round(Number(kb) / 1024)]));
    await new Promise<void>((done, fail) => { connection.subscriptionBuilder().onApplied(() => done()).onError(() => fail(new Error('content_head'))).subscribe(['SELECT * FROM content_head', 'SELECT * FROM world_clock']); });
    const head = (): any => [...(connection.db as any).contentHead.iter()].find((row: any) => row.packId === 'live');
    // Somebody is in the world, so that its steps have something to do. Every tick is written down as it arrives.
    await stage.join(`Load${Date.now().toString(36).slice(-4)}`); const ticks: number[] = []; (connection.db as any).worldClock.onUpdate(() => ticks.push(performance.now()));
    const pace = (from: number, to: number) => { const own = ticks.filter(at => at >= from && at <= to), gaps = own.slice(1).map((at, index) => at - own[index]!).sort((a, b) => a - b); return { steps: own.length, 'per second': Math.round(own.length / (to - from) * 10_000) / 10, 'ms between two, half of them': Math.round(gaps[gaps.length >> 1] ?? 0), 'ms between two, at most': Math.round(gaps.at(-1) ?? 0) }; };
    // Quests are published with their words, which this file does not have. New things fill the place of what is missing up to the most the world takes, and go again.
    const rows: any[] = bootstrapContentDefinitions().filter(row => row.kind !== 'quest'), wood = rows.find(row => row.id === 'item:wood');
    const all = [...rows, ...Array.from({ length: MAX_CONTENT_UPSERTS_PER_PUBLISH - rows.length }, (_, index) => ({ ...wood, id: `item:load_fixture_${index}`, displayName: `Load Fixture ${index}` }))], extra = all.slice(rows.length).map(row => row.id);
    const publish = async (count: number, note: string, deletes: readonly string[] = []): Promise<void> => {
      const upserts = JSON.stringify(all.slice(0, count).map(row => ({ id: row.id, kind: row.kind, json: JSON.stringify(row) }))), before = await memory(), last = ticks.at(-1) ?? performance.now(), begun = performance.now();
      await connection.reducers.publishContentChangeSet({ packId: 'live', expectedRevision: head().revision, clientMutationId: `content-whole-${head().revision}-${count}`, upserts, deletes: JSON.stringify(deletes), note });
      const done = performance.now(), after = await memory(); await stage.sleep(10_000);
      const first = ticks.find(at => at > done) ?? NaN, still = [last, ...ticks.filter(at => at > last && at < done + 5000)], stands = Math.max(...still.slice(1).map((at, index) => at - still[index]!));
      const row = { note, definitions: count, 'MB sent': Math.round(upserts.length / 1e5) / 10, ms: Math.round(done - begun), 'the world stood still, ms': Math.round(stands), 'first step after it, ms': Math.round(first - done), 'the ten seconds after it': pace(done, done + 10_000), before, after }; told.push(row); console.log(JSON.stringify(row));
    };
    // The world writes every row it is sent, also one that is as before: so the content stays what it is.
    await stage.sleep(10_000); console.log(JSON.stringify({ 'ten seconds before all of it': pace(performance.now() - 10_000, performance.now()) }));
    for (const round of (process.env['CONTENT_ROUNDS'] ?? '1,2,3').split(',')) {
      for (const count of [500, 2000, rows.length, all.length]) await publish(count, `round ${round}`);
      for (let from = 0; from < extra.length; from += MAX_CONTENT_DELETES_PER_PUBLISH) await publish(1, 'the extra things go', extra.slice(from, from + MAX_CONTENT_DELETES_PER_PUBLISH));
    }
    await writeFile(join(stage.out, 'content-whole.json'), JSON.stringify(told, null, 1));
  },
};
