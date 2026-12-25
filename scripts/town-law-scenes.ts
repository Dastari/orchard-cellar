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
  for (let presses = 1; presses < 6; presses += 1) {
    await who.key('KeyT'); await who.settle(900); const row: any = await who.page.evaluate(`(() => { const o = window.__orchardOverworld.snapshot(), own = o.players.find(({ identity }) => identity.toHexString() === o.identityHex); return { low: own?.low, x: own?.x / ${TILE}, y: own?.y / ${TILE} }; })()`);
    console.log(JSON.stringify({ presses, ...row })); if (row.low === true) return;
  }
}
/** Looks at the goblet of the smith and takes it, from the low walk. Whether it was under the coat afterwards. */
async function take(who: Traveller, picture: string): Promise<string> {
  await who.key('KeyE'); await who.settle(900); await who.shot(`${picture}-1-asked`); await who.key('KeyE');
  for (let part = 0; part < 60; part += 1) {
    await who.settle(150); const row: any = await who.page.evaluate(`(() => { const l = ${LAW}; return l === null ? null : { stage: l.handStage, carried: l.carriedGoods, sought: l.soughtStage }; })()`);
    if (row?.carried.length > 0) return 'taken'; if (row?.sought) return 'called'; if (row?.stage === 'warned') { await who.shot(`${picture}-2-warned`); return 'warned'; }
  }
  return 'nothing';
}

export const TOWN_LAW_SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = {
  /** By day in the smithy: seen the first time, a guard the second, the question, the watch room and out again. */
  async townlaw(stage) {
    await hour(stage, 13); const who = await stage.join(`Tom${tag}`); await who.look(3); await who.lever('space', 'space:willow_smith', 15, 24); await who.settled(); await stage.sleep(1500);
    console.log(JSON.stringify({ 'in the room': await people(who) })); await low(who);
    const tries: string[] = [];
    for (let turn = 1; turn <= 4; turn += 1) { const came = await take(who, `townlaw-${turn}`); tries.push(came); if (came === 'called' || came === 'taken') break; await who.key('Escape'); await stage.sleep(4500); }
    console.log(JSON.stringify({ tries }));
    const steps: Record<string, unknown>[] = [], begun = Date.now(); let last = '';
    while (Date.now() - begun < 90_000) {
      const now: any = await who.page.evaluate(`(() => { const l = ${LAW}; return l === null ? { sought: '' } : { sought: l.soughtStage, guard: String(l.guard) }; })()`), near = (await people(who)).filter(({ id }) => GUARDS.includes(id));
      if (now.sought !== last) { steps.push({ after: Math.round((Date.now() - begun) / 1000), sought: now.sought, guards: near }); await stage.sleep(400); await who.shot(`townlaw-sought-${steps.length}-${now.sought || 'none'}`); last = now.sought; }
      if (now.sought === 'held') break; await stage.sleep(250);
    }
    console.log(JSON.stringify({ steps }));
    if (last === 'held') { await stage.sleep(1500); await who.shot('townlaw-question'); }
  },
  /** Beside the round of the guards in the street, by night: where they are and how far they go in a minute. */
  async guards(stage) {
    await hour(stage, 21); const first = law.guards[0]!.round[0]!, who = await stage.join(`Gus${tag}`); await who.look(3); await who.to(first.tileX, first.tileY + 2); await who.settled(); const seen: unknown[] = [];
    for (let part = 0; part < 8; part += 1) { seen.push((await people(who)).filter(({ id }) => GUARDS.includes(id)).map(({ name, x, y, doing }) => `${name} ${x.toFixed(1)},${y.toFixed(1)} ${doing}`)); if (part % 2 === 0) await who.shot(`guards-${part}`); await stage.sleep(5000); }
    console.log(JSON.stringify(seen));
  },
};
