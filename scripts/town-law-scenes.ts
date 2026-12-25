/* eslint-disable @typescript-eslint/no-explicit-any -- rows of the snapshot are read by path */
import { authorityDayProgress, bootstrapContentRegistry, clockMinutesAtDayProgress, TICKS_PER_DAY, townLawOf } from '../packages/sim/src/index.js';
import type { Stage, Traveller } from './travel-connected.js';

/** The law of a town in the disposable world of scripts/travel-world.sh, played by keys like a person. */
const tag = Date.now().toString(36).slice(-4), TILE = 256, registry = bootstrapContentRegistry(), law = townLawOf(registry)!;
const GUARDS = law.guards.map(({ npc }) => registry.npcs.get(npc as `npc:${string}`)!.runtimeId);
/** The hour of the world, for everybody. */
async function hour(stage: Stage, wanted: number): Promise<void> {
  const tick = Array.from({ length: 24 * 4 }, (_, part) => BigInt(TICKS_PER_DAY) * 10n + BigInt(Math.floor(TICKS_PER_DAY * part / 96))).find(at => Math.floor(clockMinutesAtDayProgress(authorityDayProgress(at)) / 60) === wanted)!;
  await stage.owner.world.connection.reducers.setWorldTime({ calendarTick: tick }); await stage.sleep(1500);
}
const LAW = 'window.__orchardOverworld.townStatus().law';
async function people(who: Traveller): Promise<{ id: string; name: string; x: number; y: number; doing: string }[]> {
  return await who.page.evaluate(`[...window.__orchardOverworld.snapshot().npcs].map(row => row[1] ?? row).filter(n => n.displayName).map(n => ({ id: String(n.id), name: n.displayName, x: n.x / ${TILE}, y: n.y / ${TILE}, doing: n.wanderDirection }))`);
}
/** Goes over to the low walk, and says how often the key was needed. */
async function low(who: Traveller): Promise<void> {
  for (let presses = 0; presses < 6; presses += 1) {
    if (presses > 0) await who.key('KeyT'); await who.settle(900); const row: any = await who.page.evaluate(`(() => { const o = window.__orchardOverworld.snapshot(), own = o.players.find(({ identity }) => identity.toHexString() === o.identityHex); return { low: own?.low, x: own?.x / ${TILE}, y: own?.y / ${TILE} }; })()`);
    console.log(JSON.stringify({ presses, ...row })); if (row.low === true) return;
  }
}
/** Looks at the goblet of the smith and takes it, from the low walk. Whether it was under the coat afterwards. */
async function take(who: Traveller, picture: string): Promise<string> {
  const at = async (): Promise<{ stage: string; carried: string[]; sought: string }> => await who.page.evaluate(`(() => { const l = ${LAW}; return { stage: l?.handStage ?? '', carried: l?.carriedGoods ?? [], sought: l?.soughtStage ?? '' }; })()`);
  const had = (await at()).carried.length, seen: string[] = [], begun = Date.now(); let last = '', pressed = 0;
  await who.key('KeyE');
  while (Date.now() - begun < 15_000) {
    const now = await at(), told = `${now.stage || '-'}/${now.sought || '-'}/${now.carried.length}`;
    if (told !== last) { seen.push(`${Date.now() - begun} ms ${told}`); last = told; }
    const came = now.carried.length > had ? 'taken' : now.sought ? 'called' : now.stage === 'warned' ? 'warned' : '';
    if (came) { await who.shot(`${picture}-${came}`); console.log(JSON.stringify({ picture, came, seen })); return came; }
    // The second press counts once there was time to read, and is only made while the question still stands.
    if (now.stage === 'asked' && pressed < 3 && Date.now() - begun > 900 * (pressed + 1)) { pressed += 1; await who.key('KeyE'); }
    await who.settle(100);
  }
  await who.shot(`${picture}-nothing`); console.log(JSON.stringify({ picture, came: 'nothing', pressed, seen })); return 'nothing';
}

/** Speaks to the smith and opens the shop. Upright: on the low walk the key takes things instead. */
async function stock(stage: Stage, who: Traveller, picture: string, standsLow = false): Promise<void> {
  if (standsLow) { await who.key('KeyT'); await stage.sleep(1500); } await who.key('KeyE'); await stage.sleep(1200); await who.shot(`${picture}-talk`); await who.key('Enter'); await stage.sleep(700); await who.key('Digit3'); await stage.sleep(1200); await who.shot(picture);
}

export const TOWN_LAW_SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = {
  /** By day in the smithy: seen the first time, a guard the second, the question, the watch room and out again. */
  async townlaw(stage) {
    // By night, with the smith at home, the goblet goes under the coat and stays there.
    const inside = async (tileX: number) => { await who.lever('space', 'space:willow_smith', tileX, 24); await who.settled(); await stage.sleep(700); await low(who); };
    const here = async () => (await people(who)).filter(({ x, y }) => x > 8 && x < 24 && y > 19 && y < 32).map(({ name, x, y, doing }) => `${name} ${x.toFixed(1)},${y.toFixed(1)} ${doing}`);
    await hour(stage, 2); const who = await stage.join(`Tom${tag}`); await who.look(3); let came = '';
    for (let wait = 0; wait < 120 && (await here()).some(told => told.startsWith('Bram')); wait += 5) await stage.sleep(5000);
    console.log(JSON.stringify({ night: await here() }));
    for (let nth = 1; nth < 8 && came !== 'taken'; nth += 1) { await inside(15); came = await take(who, `townlaw-night-${nth}`); }
    // By day at the counter for the light, again and again until the smith has called for a guard.
    await hour(stage, 8); for (let wait = 0; wait < 300 && !(await here()).some(told => told.startsWith('Bram')); wait += 5) await stage.sleep(5000);
    console.log(JSON.stringify({ day: await here() })); await inside(17);
    for (let nth = 1; nth < 20 && came !== 'called'; nth += 1) { came = await take(who, `townlaw-day-${nth}`); if (came === 'taken') await who.key('KeyE'); await stage.sleep(came === 'called' ? 0 : 3500); }
    const steps: Record<string, unknown>[] = [], begun = Date.now(); let last = '', comes = 0;
    while (Date.now() - begun < 90_000) {
      const now: any = await who.page.evaluate(`(() => { const l = ${LAW}; return l === null ? { sought: '' } : { sought: l.soughtStage, guard: String(l.guard) }; })()`), near = (await people(who)).filter(({ id }) => GUARDS.includes(id));
      if (now.sought !== last) { steps.push({ after: Math.round((Date.now() - begun) / 1000), sought: now.sought, guards: near }); await stage.sleep(400); await who.shot(`townlaw-sought-${steps.length}-${now.sought || 'none'}`); last = now.sought; }
      if (now.sought === 'sought' && comes < 6 && near.some(({ x, y }) => x < 32 && y < 32)) await who.shot(`townlaw-guard-comes-${comes += 1}`);
      if (now.sought === 'held') break; await stage.sleep(250);
    }
    console.log(JSON.stringify({ steps }));
    if (last !== 'held') return; await stage.sleep(1500); await who.shot('townlaw-question');
    // The three answers stand below each other; the world is asked which one was taken. TOWN_CHOICE=give|pay|sit.
    const choice = process.env['TOWN_CHOICE'] ?? 'sit'; await who.page.mouse.click(853, { give: 319, pay: 375, sit: 441 }[choice]!); await stage.sleep(2500); await who.settled();
    const own = async () => console.log(JSON.stringify({ choice, after: Math.round((Date.now() - begun) / 1000), at: who.at(), law: await who.page.evaluate(`JSON.stringify(${LAW}, (_, value) => typeof value === 'bigint' ? String(value) : value)`) }));
    await own(); await who.shot(`townlaw-${choice}`);
    if (choice !== 'sit') { await who.lever('space', 'space:willow_smith', 16, 24); await who.settled(); await stock(stage, who, `townlaw-${choice}-shop`, true); return; }
    // A new join in the middle of it: the same room and the same clock. The world may be published again meanwhile.
    await stage.sleep(Number(process.env['TOWN_PAUSE'] ?? 5) * 1000); const again = who; await who.page.reload({ waitUntil: 'domcontentloaded' }); await who.until('playing', `window.__orchardOverworld?.connectionStatus?.().presentation === 'playing' && ${LAW} !== undefined`, 60_000); await again.look(3); await again.settled(); await stage.sleep(1500); await again.shot('townlaw-sit-again');
    console.log(JSON.stringify({ again: again.at(), law: await again.page.evaluate(`JSON.stringify(${LAW}, (_, value) => typeof value === 'bigint' ? String(value) : value)`) }));
    await again.until('out', `${LAW}?.soughtStage !== 'sitting'`, 150_000); await again.settled(); await stage.sleep(1500); await again.shot('townlaw-out'); console.log(JSON.stringify({ out: again.at() }));
  },
  /** Where the smith is through a night and a day, and which way they look. */
  async townsmith(stage) {
    const who = await stage.join(`Sim${tag}`); await who.lever('space', 'space:willow_smith', 12, 28); await who.settled(); const wanted = registry.npcs.get('npc:willow_smith')!.runtimeId;
    for (const at of (process.env["TOWN_HOURS"] ?? "2,5,8,13,18").split(",").map(Number)) { await hour(stage, at); const seen: string[] = []; for (let part = 0; part < Number(process.env["TOWN_LOOKS"] ?? 8); part += 1) { await stage.sleep(2500); seen.push(await who.page.evaluate(`(() => { const n = [...window.__orchardOverworld.snapshot().npcs].map(row => row[1] ?? row).find(({ id }) => String(id) === '${wanted}'); return n === undefined ? 'away' : [(n.x / 256).toFixed(1), (n.y / 256).toFixed(1), n.wanderDirection, n.direction, n.facing].join(' '); })()`)); } console.log(JSON.stringify({ at, seen })); }
  },
  /** The prices of the smith for somebody with a good name. */
  async townshop(stage) {
    await hour(stage, 13); const who = await stage.join(`Sid${tag}`); await who.look(3); await who.lever('space', 'space:willow_smith', 16, 24); await who.settled(); await stage.sleep(1200); await stock(stage, who, 'townlaw-fair-shop');
  },
  /** Beside the round of the guards in the street, by night: where they are and how far they go in a minute. */
  async guards(stage) {
    await hour(stage, 21); const first = law.guards[0]!.round[0]!, who = await stage.join(`Gus${tag}`); await who.look(3); await who.to(first.tileX, first.tileY + 2); await who.settled(); const seen: unknown[] = [];
    for (let part = 0; part < 8; part += 1) { seen.push((await people(who)).filter(({ id }) => GUARDS.includes(id)).map(({ name, x, y, doing }) => `${name} ${x.toFixed(1)},${y.toFixed(1)} ${doing}`)); if (part % 2 === 0) await who.shot(`guards-${part}`); await stage.sleep(5000); }
    console.log(JSON.stringify(seen));
  },
};
