import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime, TILE_SIZE_FIXED as T } from '@orchard/sim';
import type { Stage, Traveller } from '../travel-connected.js';
import { packs } from './shore-encounters.js';
import { QUAY } from './north-quay.js';

interface Foe {
  x: number;
  y: number;
  health: number;
  kind: string;
}

/** Supply a weapon, training, travel and healing in the disposable world. Only
 * actual blows count. No test lever writes a defeat, statistic or quest step. */
export async function hunt(stage: Stage, who: Traveller, place: string, subject: string, done: () => Promise<boolean>) {
  const sites = packs.filter((p) => p.place === place && (!subject || p.row.members.some((m) => m.enemy === 'enemy:' + subject)));
  if (!sites.length) throw Error('No pack at the destination');
  const night = sites.some((p) => p.row.roles.includes('night_watch'));
  const calendarTick = BigInt(Math.round((3 + dayProgressAtClockTime(night ? 22 : 12)) * AUTHORITY_TICKS_PER_DAY));
  const travel = (x: number, y: number) => who.lever('space', 'space:northern_lands', x, y);
  await travel(QUAY.tileX, QUAY.tileY);
  await stage.owner.world.connection.reducers.setWorldTime({ calendarTick });
  await who.lever('hotbar', 'hearth_legendary_sword', 1, 0);
  await who.lever('skill', 'combat', 60000);
  await who.settled();
  await who.key('Digit1');
  await stage.sleep(600);
  const see = (): Promise<Foe[]> =>
    who.page.evaluate(`(() => {
    const s = window.__orchardOverworld.snapshot();
    const ids = new Map([...s.outdoorEnemyProfiles].filter(p => ${JSON.stringify(sites.map((s) => s.row.runtimeId))}.includes(p.encounterId)).map(p => [p.npcId,p.enemyKind]));
    return [...s.npcs].filter(n => n.health > 0 && ids.has(n.id)).map(n => ({x:n.x, y:n.y, health:n.health,kind:ids.get(n.id)}));
  })()`);
  const start = Date.now();
  for (let pass = 0; Date.now() - start < 300000 && !(await done()); pass++) {
    // A resting land camp checks once in 200 ticks while the traveller is away.
    await travel(QUAY.tileX, QUAY.tileY);
    await stage.sleep(pass === 0 ? 12000 : 32000);
    for (const { row } of sites) {
      await travel(row.tileX, row.tileY);
      await stage.sleep(750);
      await who.settled();
      for (let hit = 0; hit < 100 && !(await done()); hit++) {
        const foes = (await see()).filter((o) => !subject || o.kind === subject);
        const foe = foes.sort((a, b) => a.health - b.health)[0];
        if (!foe) break;
        await who.lever('heal');
        await travel(Math.floor(foe.x / T), Math.floor(foe.y / T) + 1);
        await stage.sleep(170);
        await who.key('KeyW', 40);
        await who.key('KeyF');
        await stage.sleep(780);
      }
      if (await done()) break;
    }
  }
  if (!(await done())) throw Error('No advance after fighting in the quest area');
  const noon = BigInt(Math.round((3 + dayProgressAtClockTime(12)) * AUTHORITY_TICKS_PER_DAY));
  await stage.owner.world.connection.reducers.setWorldTime({
    calendarTick: noon,
  });
}
