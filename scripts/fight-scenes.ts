/* eslint-disable @typescript-eslint/no-explicit-any -- rows of the snapshot are read by path */
import { bootstrapContentDefinitions } from '../packages/sim/src/index.js';
import type { Stage, Traveller } from './travel-connected.js';

/** Fights out of doors in the disposable world of scripts/travel-world.sh, played by keys and mouse like a person. */
const TILE = 256, tag = Date.now().toString(36).slice(-4);
interface Foe { readonly id: string; readonly name: string; readonly kind: string; readonly x: number; readonly y: number; readonly health: number }
interface Field { readonly x: number; readonly y: number; readonly spaceId: number; readonly health: number; readonly foes: readonly Foe[] }
const LOOK = `(() => { const s = window.__orchardOverworld.snapshot(), p = s.players.find(row => row.identity.toHexString() === s.identityHex), ids = new Set([...s.outdoorEnemyProfiles].map(row => row.npcId));
  return { x: p.x, y: p.y, spaceId: p.spaceId, health: s.stats?.healthCenti ?? 0, foes: [...s.npcs].filter(n => ids.has(n.id) && n.health > 0).map(n => ({ id: String(n.id), name: n.displayName, kind: n.kind, x: n.x, y: n.y, health: n.health })) }; })()`;
const KEYS = { left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS' } as const;

/** Goes to the nearest foe and strikes until none is left or the time is over; a picture every `every` ms. */
async function fight(stage: Stage, who: Traveller, name: string, ms: number, every = 4000): Promise<Record<string, unknown>> {
  const see = async (): Promise<Field> => await who.page.evaluate(LOOK) as Field, begun = Date.now(), held = new Set<string>(), names = new Set<string>();
  const hold = async (keys: readonly string[]): Promise<void> => {
    for (const key of [...held]) if (!keys.includes(key)) { await who.page.keyboard.up(key); held.delete(key); }
    for (const key of keys) if (!held.has(key)) { await who.page.keyboard.down(key); held.add(key); }
  };
  let targeted = 0, next = 0, shots = 0, falls = 0, worst = Infinity, seen = await see(), least = Infinity, most = 0;
  while (Date.now() - begun < ms) {
    seen = await see(); const sum = seen.foes.reduce((all, foe) => all + foe.health, 0); for (const foe of seen.foes) names.add(foe.name); most = Math.max(most, sum); least = Math.min(least, sum);
    if (Date.now() - begun > shots * every) { await who.shot(`${name}-${String(shots).padStart(2, '0')}`); shots += 1; }
    worst = Math.min(worst, seen.health); if (seen.health < 4000) { falls += 1; await who.lever('heal').catch(() => undefined); }
    const near = [...seen.foes].sort((a, b) => Math.hypot(a.x - seen.x, a.y - seen.y) - Math.hypot(b.x - seen.x, b.y - seen.y))[0]; if (near === undefined) { if (most > 0) break; await stage.sleep(200); continue; }
    const beside = near.y + (near.health > 1000 ? 1.6 : 1.1) * TILE, dx = near.x - seen.x, dy = beside - seen.y, far = Math.hypot(dx, dy) / TILE;
    await hold(far < .5 ? [] : [...(Math.abs(dx) > TILE / 3 ? [dx < 0 ? KEYS.left : KEYS.right] : []), ...(Math.abs(dy) > TILE / 3 ? [dy < 0 ? KEYS.up : KEYS.down] : [])]);
    // One stands a step below, looks up and strikes with F, not faster than the breath lasts.
    if (far < .9 && Date.now() > next) {
      await hold([]); if (targeted < 6) { targeted += 1; const { width, height } = who.page.viewportSize(); await who.page.mouse.click(width / 2 + (near.x - seen.x) / TILE * 48, height / 2 + (near.y - seen.y) / TILE * 48 - 50); }
      await who.key(KEYS.up, 40); await who.key('KeyF'); next = Date.now() + 900;
    }
    await stage.sleep(90);
  }
  await hold([]); await stage.sleep(800); await who.shot(`${name}-end`);
  return { scene: name, foes: [...names], 'health of the foes': `${most} to ${seen.foes.length === 0 ? 0 : least}`, 'left standing': seen.foes.length, seconds: Math.round((Date.now() - begun) / 1000), 'times healed': falls, 'own Health at worst': Math.round(worst / 100) };
}
async function armed(stage: Stage, name: string, weapon: string, tileX: number, tileY: number): Promise<Traveller> {
  const who = await stage.join(`${name}${tag}`); await who.look(3); await who.lever('hotbar', weapon, 1, 0); await who.lever('skill', 'combat', 60_000); await who.to(tileX, tileY); await who.settled(); await who.lever('heal').catch(() => undefined); await who.key('Digit1'); await stage.sleep(600); return who;
}
const GREAT = ['river_giant', 'parasol_queen', 'rime_stag', 'storm_bird', 'crystal_wyrm', 'walking_ruin'];

export const FIGHT_SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = {
  /** Against the band of robbers on the coast. `FIGHT_WITH` names the weapon. */
  async robbers(stage) {
    const who = await armed(stage, 'Rob', process.env['FIGHT_WITH'] ?? 'steel_spear', 557, 466); await who.shot('robbers-before'); console.log(JSON.stringify(await fight(stage, who, 'robbers', 60_000)));
  },
  /** Great foes, which have no place of their own in the world yet: each gets a camp for itself, `FIGHT_FOES` names them and `FIGHT_AT` the first tile; the others stand forty tiles further east each. */
  async greatfoes(stage) {
    const { connection } = stage.owner.world, camp = bootstrapContentDefinitions().find(row => row.id === 'encounter:road_camp') as any, foes = (process.env['FIGHT_FOES'] ?? 'river_giant').split(','), [left = 400, top = 400] = (process.env['FIGHT_AT'] ?? '400,400').split(',').map(Number);
    await new Promise<void>((done, fail) => { connection.subscriptionBuilder().onApplied(() => done()).onError(() => fail(new Error('content_head'))).subscribe(['SELECT * FROM content_head']); });
    const head = [...(connection.db as any).contentHead.iter()].find((row: any) => row.packId === 'live'), { things, ground, ...bare } = camp; void things;
    const camps = foes.map((foe, index) => { const tileX = left + index * 40; return { ...bare, id: `encounter:look_${foe}`, runtimeId: `look-${foe}`, runtimeIndex: 60 + GREAT.indexOf(foe), tileX, tileY: top, activation: 'interact', arena: { resetTicks: 160, healthPermillePerPlayer: 700, damagePermillePerPlayer: 80, mostPlayers: 6 }, radiusTiles: 13, roles: ['great_foe'], levels: [18, 18], members: [{ enemy: `enemy:${foe}`, tileX, tileY: top }], ground: { ...ground, recovery: { tileX, tileY: top + 22 } } }; });
    await connection.reducers.publishContentChangeSet({ packId: 'live', expectedRevision: head.revision, clientMutationId: `fight-${head.revision}-${tag}`, upserts: JSON.stringify(camps.map(row => ({ id: row.id, kind: 'encounter', json: JSON.stringify(row) }))), deletes: '[]', note: 'Great foes to look at' });
    await stage.sleep(2500);
    await Promise.all(camps.map(async ({ tileX }, index) => { const who = await armed(stage, foes[index]!.replace(/\W|_/gu, '').slice(0, 5), process.env['FIGHT_WITH'] ?? 'gold_sword', tileX, top + 2); await who.key('KeyE'); await stage.sleep(3500); console.log(JSON.stringify(await fight(stage, who, foes[index]!, Number(process.env['FIGHT_MS'] ?? 40_000)))); }));
  },
};
