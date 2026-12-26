import { writeFile } from 'node:fs/promises';
import { loadavg } from 'node:os';
import { join } from 'node:path';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '../packages/sim/src/index.js';
import { RAIN_FORCES, rainForceName, rainLookAt, type RainForce } from '../packages/sim/src/rain-look.js';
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

/** What each frame cost while somebody is under way: the weather, the ground (its wet lies in it), the things (wet roofs lie in them) and the whole. */
const PARTS = ['weather', 'ground', 'painterDraw'] as const;
const WATCH = `(() => { const o = window.__orchardOverworld, seen = window.__rainSeen = []; let going = window.__rainWatch = {}, mine = going, last = performance.now();
  const next = at => { if (window.__rainWatch !== mine) return; const now = o.renderMetrics(), of = id => now.stages.find(one => one.id === id)?.latest ?? 0, here = o.predictedPosition();
    seen.push([${PARTS.map(id => `of('${id}')`).join()}, now.frame.latest, at - last, here ? here.x / 256 : 0, here ? here.y / 256 : 0]); last = at; requestAnimationFrame(next); }; requestAnimationFrame(next); })()`;
/** On and on in one direction, and round what stands in the way. */
async function wander(stage: Stage, who: Traveller, ahead: string, ms: number): Promise<number[][]> {
  const at = async () => await who.page.evaluate('(() => { const p = window.__orchardOverworld.predictedPosition(); return [p.x / 256, p.y / 256]; })()') as [number, number];
  const across = ahead === 'KeyA' || ahead === 'KeyD' ? ['KeyW', 'KeyS'] : ['KeyA', 'KeyD'];
  await who.page.evaluate(WATCH); await who.page.keyboard.down(ahead); let side = 0, stuck = 0;
  try { for (let from = await at(), end = Date.now() + ms; Date.now() < end;) {
    await stage.sleep(250); const now = await at();
    if (Math.hypot(now[0] - from[0], now[1] - from[1]) < .3) { stuck += 1; if (stuck % 4 === 0) side ^= 1; await who.key(across[side]!, 350 * Math.min(4, stuck)); } else stuck = 0;
    from = now;
  } } finally { await who.page.keyboard.up(ahead); }
  return await who.page.evaluate('(window.__rainWatch = null, window.__rainSeen)') as number[][];
}

/** A moment about this hour of a summer day in which rain that is switched on has this force, and keeps it for a while. */
function momentOf(force: RainForce, hour: number): bigint {
  // Another year than that of the dry pictures: after a jump of the clock the land is at once as wet as the rain makes it.
  for (let year = 1; year < 40; year += 1) for (let day = 3; day < 6; day += 1) for (let late = 0; late < 2; late += .25) {
    const tick = BigInt(Math.round((year * 12 + day + dayProgressAtClockTime(Math.floor((hour + late) % 24), late % 1 * 60)) * AUTHORITY_TICKS_PER_DAY));
    const looks = [tick, tick + BigInt(Math.round(AUTHORITY_TICKS_PER_DAY / 24))].map(one => rainLookAt('rain', one));
    if (looks.every(look => Number.isInteger(look.force) && rainForceName(look) === force)) return tick;
  }
  throw new Error(`no ${force} at ${hour}`);
}
/** Null: a clear sky and dry ground. */
async function rain(stage: Stage, force: RainForce | null, hour: number): Promise<void> {
  const refused = await stage.owner.trySetWeather(force === null ? 'clear' : 'rain'); if (refused !== null) throw new Error(refused);
  await stage.owner.world.connection.reducers.setWorldTime({ calendarTick: force === null ? BigInt(Math.round((3 + dayProgressAtClockTime(hour)) * AUTHORITY_TICKS_PER_DAY)) : momentOf(force, hour) });
  await stage.sleep(2500);
}
const TILES = [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [2, 1], [-2, 1], [2, -1], [0, 2], [-2, -2], [3, 3], [-3, 3], [4, 0], [0, 4], [-4, 0], [0, -4]] as const;
/** To this tile or a free one beside it. */
async function near(who: Traveller, x: number, y: number): Promise<void> {
  for (const [dx, dy] of TILES) try { await who.to(x + dx, y + dy); await who.settled(); return; } catch { /* the next one */ }
  throw new Error(`no free tile at ${x},${y}`);
}
const placesOf = (text: string): [string, number, number][] => text.split(';').map(one => { const [name, at] = one.split('=') as [string, string], [x, y] = at.split(',').map(Number) as [number, number]; return [name, x, y]; });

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
  /** RAIN_PLACES=name=x,y;name=x,y  RAIN_FORCES=light,steady,downpour  RAIN_HOURS=11,23: a picture of each. `dry` is a force too. */
  async rain(stage) {
    const who = await stage.join(`Rain${Date.now().toString(36).slice(-4)}`), told: object[] = [];
    await who.look(Number(process.env['WEATHER_ZOOM'] ?? 2)); await who.page.evaluate('window.__orchardOverworld.setInterfaceHidden(true)');
    if (process.env['RAIN_SETUP']) await who.page.evaluate(process.env['RAIN_SETUP']);
    for (const [name, x, y] of placesOf(process.env['RAIN_PLACES'] ?? 'farm=122,449')) {
      await near(who, x, y);
      for (const hour of (process.env['RAIN_HOURS'] ?? '11').split(',').map(Number)) for (const force of (process.env['RAIN_FORCES'] ?? RAIN_FORCES.join()).split(',')) {
        await rain(stage, force === 'dry' ? null : force as RainForce, hour); await stage.sleep(1500); await who.shot(`${name}-${hour}-${force}`);
        const seen: [number, number][] = await who.page.evaluate(FRAMES(2500)), of = (at: 0 | 1) => [part(seen.map(one => one[at]), .5), part(seen.map(one => one[at]), .95)];
        told.push({ name, hour, force, frames: seen.length, weather: of(0), frame: of(1) }); console.log(JSON.stringify(told.at(-1)));
      }
    }
    await writeFile(join(stage.out, 'rain.json'), JSON.stringify(told, null, 1));
  },
  /** RAIN_ROADS=x,y,KeyD: `rain.cpuprofile` of eight seconds on foot in a downpour. */
  async rainprofile(stage) {
    const who = await stage.join(`Prof${Date.now().toString(36).slice(-4)}`), [x, y, ahead] = (process.env['RAIN_ROADS'] ?? '122,449,KeyA').split(',') as [string, string, string];
    await who.look(Number(process.env['WEATHER_ZOOM'] ?? 2)); await rain(stage, 'downpour', NOON); await near(who, Number(x), Number(y)); await wander(stage, who, ahead, 3000);
    const tools = await who.page.context().newCDPSession(who.page); await tools.send('Profiler.enable'); await tools.send('Profiler.setSamplingInterval', { interval: 250 }); await tools.send('Profiler.start');
    const seen = await wander(stage, who, ahead, 8000), { profile } = await tools.send('Profiler.stop');
    await writeFile(join(stage.out, 'rain.cpuprofile'), JSON.stringify({ ...profile, frames: seen.length }));
  },
  /** RAIN_PLACES as above: the moment in which rain begins over dry land. All squares, roofs and hills in sight get wet at once then. In turns with the same
   * stretch of time without rain, RAIN_TIMES times. */
  async rainbegins(stage) {
    const who = await stage.join(`Beg${Date.now().toString(36).slice(-4)}`), told: object[] = []; await who.look(Number(process.env['WEATHER_ZOOM'] ?? 2));
    for (const [name, x, y] of placesOf(process.env['RAIN_PLACES'] ?? 'quay=194,408')) {
      await near(who, x, y);
      for (let turn = 0; turn < Number(process.env['RAIN_TIMES'] ?? 3); turn += 1) for (const begins of [false, true]) {
        // Dry land at an hour in which rain, once it is switched on, is a downpour: so the clock does not jump when it begins.
        await rain(stage, null, NOON); await stage.owner.world.connection.reducers.setWorldTime({ calendarTick: momentOf('downpour', NOON) }); await stage.sleep(2500);
        await who.page.evaluate(WATCH); await stage.sleep(3000); const from = await who.page.evaluate('window.__rainSeen.length') as number;
        if (begins) { const refused = await stage.owner.trySetWeather('rain'); if (refused !== null) throw new Error(refused); }
        await stage.sleep(7000); const seen = (await who.page.evaluate('(window.__rainWatch = null, window.__rainSeen)') as number[][]).slice(2), after = seen.slice(from), before = seen.slice(0, from);
        const of = (rows: number[][]) => Object.fromEntries([...PARTS, 'frame', 'apart'].map((id, at) => { const values = rows.map(one => one[at]!); return [id, [part(values, .5), part(values, .95), part(values, 1)]]; }));
        told.push({ name, begins, load: Math.round(loadavg()[0]!), frames: seen.length, before: of(before), after: of(after) }); console.log(JSON.stringify(told.at(-1)));
      }
      await who.shot(`begins-${name}`);
    }
    await writeFile(join(stage.out, 'rainbegins.json'), JSON.stringify(told, null, 1));
  },
  /** RAIN_ROADS=x,y,KeyD;x,y,KeyA: the cost of walking and riding there, dry and in the rain, RAIN_TIMES times back to back, with the load of the computer
   * beside it. RAIN_WEBGL=1: the other way of drawing. */
  async rainroads(stage) {
    const webgl = process.env['RAIN_WEBGL'] === '1', told: object[] = [], ms = Number(process.env['RAIN_MS'] ?? 6000);
    const who = await stage.join(`Ride${Date.now().toString(36).slice(-4)}`, 'desktop', undefined, webgl ? async page => { await page.addInitScript(`localStorage.setItem('orchard.video.experimental-webgl', 'true')`); } : undefined);
    await who.look(Number(process.env['WEATHER_ZOOM'] ?? 2)); if (process.env['RAIN_SETUP']) await who.page.evaluate(process.env['RAIN_SETUP']);
    const roads = (process.env['RAIN_ROADS'] ?? '122,449,KeyA').split(';').map(road => road.split(',') as [string, string, string]);
    for (const on of (process.env['RAIN_ON'] ?? 'foot,horse').split(',')) {
      const forces = (process.env['RAIN_FORCES'] ?? 'dry,downpour').split(',');
      for (const force of Array.from({ length: Number(process.env['RAIN_TIMES'] ?? 1) }, () => forces).flat()) {
        await rain(stage, force === 'dry' ? null : force as RainForce, NOON); const seen: number[][] = [];
        for (const [x, y, ahead] of roads) {
          await near(who, Number(x), Number(y)); if (on === 'horse') { await who.lever('ride' as never, 'horse', 0); await stage.sleep(600); }
          seen.push(...(await wander(stage, who, ahead, ms)).slice(2));
        }
        const of = (at: number) => { const values = seen.map(one => one[at]!); return [part(values, .5), part(values, .95), part(values, 1)]; };
        const far = seen.slice(1).reduce((sum, one, n) => { const step = Math.hypot(one[5]! - seen[n]![5]!, one[6]! - seen[n]![6]!); return step < 2 ? sum + step : sum; }, 0);
        told.push({ on, force, webgl, load: Math.round(loadavg()[0]!), frames: seen.length, tiles: Math.round(far), ...Object.fromEntries(PARTS.map((id, at) => [id, of(at)])), frame: of(3), apart: of(4), long: seen.filter(one => one[3]! > 33).length });
        console.log(JSON.stringify(told.at(-1))); await who.shot(`ride-${on}-${force}${webgl ? '-gl' : ''}`);
      }
    }
    console.log(JSON.stringify(await who.page.evaluate('(() => { const { backend, worldPassFallbackReason } = window.__orchardOverworld.diagnostics().display; return { backend, worldPassFallbackReason }; })()')));
    await writeFile(join(stage.out, `rainroads${webgl ? '-gl' : ''}.json`), JSON.stringify(told, null, 1));
  },
};
