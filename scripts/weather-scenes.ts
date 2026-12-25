import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '../packages/sim/src/index.js';
import type { Stage, Traveller } from './travel-connected.js';

/** What the weather looks like and what it costs: rain, gusts with leaves and cloud shadows, by day and by night.
 *
 *   TRAVEL_MAP=<map document> bash scripts/travel-world.sh up
 *   WEATHER_AT=<x,y> bash scripts/travel-world.sh play weather      an open place with a few trees
 *
 * `weather.json` holds the time of the stage `weather` and of the whole frame for each kind (ms: middle and 95 of 100). */
const NIGHT = 23, NOON = 11;
const FRAMES = (ms: number) => `new Promise(done => { const o = window.__orchardOverworld, seen = [], begun = performance.now(); let last = -1;
  const next = () => { const now = o.renderMetrics(), stage = now.stages.find(({ id }) => id === 'weather'); if (last >= 0) seen.push([stage.latest, now.frame.latest]); last = 1;
    if (performance.now() - begun < ${ms}) requestAnimationFrame(next); else done(seen); }; next(); })`;
const part = (values: readonly number[], share: number): number => Math.round([...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * share)]! * 1000) / 1000;

async function sky(stage: Stage, mode: string, hour: number): Promise<void> {
  const { reducers } = stage.owner.world.connection;
  await reducers.setWorldTime({ calendarTick: BigInt(Math.round((3 + dayProgressAtClockTime(hour)) * AUTHORITY_TICKS_PER_DAY)) });
  const refused = await stage.owner.trySetWeather(mode); if (refused !== null) throw new Error(refused);
  await stage.sleep(1800);
}

export const WEATHER_SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = {
  async weather(stage) {
    const who: Traveller = await stage.join(`Sky${Date.now().toString(36).slice(-4)}`), [x, y] = (process.env['WEATHER_AT'] ?? '373,395').split(',').map(Number) as [number, number], told: object[] = [];
    await who.to(x, y); await who.settled(); await who.look(Number(process.env['WEATHER_ZOOM'] ?? 2));
    for (const [hour, light] of [[NOON, 'day'], [NIGHT, 'night']] as const) for (const mode of ['clear', 'rain', 'wind', 'cloudy']) {
      await sky(stage, mode, hour); await who.settled(); await who.shot(`${mode}-${light}`);
      const seen: [number, number][] = await who.page.evaluate(FRAMES(4000)), stageMs = seen.map(([one]) => one), frameMs = seen.map(([, one]) => one);
      told.push({ mode, light, frames: seen.length, weather: [part(stageMs, .5), part(stageMs, .95)], frame: [part(frameMs, .5), part(frameMs, .95)], draws: await who.page.evaluate('window.__orchardOverworld.renderMetrics().renderItems') });
      console.log(JSON.stringify(told.at(-1)));
    }
    await writeFile(join(stage.out, 'weather.json'), JSON.stringify(told, null, 1));
  },
};
