import { readFile, writeFile } from 'node:fs/promises';
import { bootstrapContentRegistry } from '../packages/sim/src/index.js';
import type { Screen, Stage, Traveller } from './travel-connected.js';

/** What can be looked at in the disposable world; each scene leaves pictures behind. */
const tag = Date.now().toString(36).slice(-4);
/** Somebody in a large house of their own, in the evening. */
const atHome = async (stage: Stage, name: string): Promise<Traveller> => {
  const one = await stage.join(`${name}${tag}`); await one.lever('home', name, 60, 60); await stage.sleep(500); await one.lever('indoors', '', 8, 11);
  await stage.sleep(2500); await one.until('indoors', `(document.querySelector('#loading-screen')?.hidden ?? true) === true`, 30_000); await one.settled(); await one.light(21); return one;
};
const beside = async (stage: Stage, who: Traveller, id: string): Promise<void> => { const stone = stage.stones.get(id)!; for (const aside of [0, 1, -1]) try { await who.to(stone.tileX + aside, stone.tileY + 2); return; } catch (error) { if (aside === -1 || !String(error).includes('blocked')) throw error; } };

export const SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = {
  /** The five stones, asleep, by day and at night. */
  async stones(stage) {
    const ada = await stage.join(`Ada${tag}`); await ada.look(3);
    for (const id of stage.stones.keys()) { await beside(stage, ada, id); await ada.light(12); await stage.sleep(250); await ada.shot(`stone-${id}-day`); }
  },
  /** The ground round a place, seen from high up: `TRAVEL_LOOK=x,y`. */
  async look(stage) {
    const [x = 659, y = 209] = (process.env['TRAVEL_LOOK'] ?? '').split(',').map(Number), eve = await stage.join(`Eve${tag}`); await eve.to(x, y); await eve.look(1); await eve.light(12); await stage.sleep(400); await eve.shot(`look-${x}-${y}`);
  },
  /** A stone wakes, by day. */
  async wake(stage) {
    const ben = await stage.join(`Ben${tag}`); await ben.look(3); await beside(stage, ben, 'moss'); await ben.light(12); await ben.key('KeyE'); await ben.film('wake-day', [700, 1700, 2700, 3100, 3400, 3800, 4300, 5000]);
  },
  /** And at night. */
  async wakenight(stage) {
    const ben = await stage.join(`Bea${tag}`); await ben.look(3); await beside(stage, ben, 'half_buried'); await ben.light(22); await ben.key('KeyE'); await ben.film('wake-night', [700, 1700, 2700, 3100, 3400, 3800, 4300, 5000]);
  },
  /** From one stone to another, seen by the traveller and by somebody at the far end; then why not again. */
  async journey(stage) {
    const [cas, dot] = await Promise.all([stage.join(`Cas${tag}`), stage.join(`Dot${tag}`)]); await Promise.all([cas.look(3), dot.look(3), cas.lever('bag', 'arcane_essence', 9, 5)]);
    for (const id of ['moss', 'middle']) { await beside(stage, cas, id); await cas.wakes(id); }
    const far = stage.stones.get('moss')!; await dot.to(far.tileX + 3, far.tileY + 3); await Promise.all([cas.light(12), dot.light(22)]);
    await cas.key('KeyE'); await stage.sleep(900); await cas.shot('window');
    for (let at = 0; at < 6 && await cas.page.evaluate(`document.querySelector('.machine-overlay:not([hidden])') !== null`); at += 1) { await cas.key('Tab'); await cas.key('Enter'); await stage.sleep(150); }
    const moments = [500, 1500, 2400, 2700, 2900, 3100, 3300, 3500, 3800, 4200, 4800]; await Promise.all([cas.film('go', moments), dot.film('come', moments)]);
    await cas.key('KeyE'); await stage.sleep(700); await cas.shot('window-rest');
  },
  /** A door from the Middle Stone's plain to another land: opened, one goes in, one looks on, a third waits at the far end.
   * `TRAVEL_DOOR=stone,hour`. */
  async door(stage) {
    const [to = 'ash', hour = '22'] = (process.env['TRAVEL_DOOR'] || 'ash,22').split(','), stone = stage.stones.get(to)!, middle = stage.stones.get('middle')!;
    const [fay, gus, hal] = await Promise.all([stage.join(`Fay${tag}`), stage.join(`Gus${tag}`), stage.join(`Hal${tag}`)]); await Promise.all([fay, gus, hal].map(one => one.look(3)));
    await fay.to(middle.tileX - 6, middle.tileY + 7); await gus.to(middle.tileX - 7, middle.tileY + 9); await hal.to(stone.tileX + 2, stone.tileY + 3); await Promise.all([fay, gus, hal].map(one => one.light(Number(hour))));
    await fay.key('KeyD', 40); await stage.sleep(600); await fay.lever('door', to);
    await Promise.all([gus.film(`door-${to}-open`, [100, 350, 600, 900, 1300, 2000]), hal.film(`door-${to}-far`, [600, 2000])]); await gus.shot(`door-${to}-stands`);
    await fay.key('KeyE'); const steps = [80, 200, 320, 440, 560, 700, 850, 1000, 1200, 1500, 2000]; await Promise.all([fay.film(`door-${to}-own`, steps), gus.film(`door-${to}-seen`, steps), hal.film(`door-${to}-out`, steps)]);
    await stage.sleep(19_000); await Promise.all([gus.film(`door-${to}-shut`, [0, 1500, 3000, 4000, 4500, 5000, 5400, 5800, 6300])]);
  },
  /** Three steps to the right and three down, seen by the one who goes and by somebody else. */
  async blink(stage) {
    const [ivy, jon] = await Promise.all([stage.join(`Ivy${tag}`), stage.join(`Jon${tag}`)]), middle = stage.stones.get('middle')!; await Promise.all([ivy.look(3), jon.look(3)]);
    await ivy.to(middle.tileX - 12, middle.tileY + 8); await jon.to(middle.tileX - 10, middle.tileY + 11); await Promise.all([ivy.light(12), jon.light(22)]);
    const moments = [40, 90, 140, 190, 240, 300, 380, 480, 700]; 
    // Every picture of the next seconds: whether the land is held to be loaded, and whether anything covers the game.
    await stage.sleep(2500); await ivy.page.evaluate(`(() => { const seen = globalThis.__seen = []; let last = ''; const look = () => { const o = window.__orchardOverworld, r = o.diagnostics().chunks.readiness, now = JSON.stringify([r?.ready, r?.reason, o.connectionStatus().presentation]); if (now !== last) { last = now; seen.push(Math.round(performance.now()) + ' ' + now); } requestAnimationFrame(look); }; look(); })()`);
    for (const [name, x, y] of [['right', 5000 + 48 * 16, 5000], ['down', 5000, 5000 + 48 * 16]] as const) { await ivy.lever('blink', '', x, y); await Promise.all([ivy.film(`blink-${name}-own`, moments), jon.film(`blink-${name}-seen`, moments)]); await stage.sleep(900); }
    console.log(await ivy.page.evaluate('globalThis.__seen.join(" | ")'));
  },
  /** Blink over open ground, and against a wall: `TRAVEL_BLINK=x,y` is where it starts. */
  async blinkspell(stage) {
    const [x = 392, y = 404] = (process.env['TRAVEL_BLINK'] || '392,404').split(',').map(Number), fay = await stage.join(`Fay${tag}`); await fay.look(3);
    await fay.lever('bag', 'staff_orb', 1, 4); await fay.lever('spell', 'magic_ways_blink|blink', 1, 8); await fay.to(x, y); await fay.light(12); await fay.settled(); await stage.sleep(600); await fay.shot('blink-bar');
    const from = fay.at(); await fay.key('Digit9'); await fay.point(3, 0); await fay.film('blink-go', [60, 160, 260, 380, 520, 700, 1000]); console.log('blink', JSON.stringify(from), JSON.stringify(fay.at()));
  },
  /** Home from the island, and what the traveller is told there. */
  async hearthspell(stage) {
    const gus = await stage.join(`Gus${tag}`); await gus.look(3); await gus.lever('bag', 'staff_orb', 1, 4); await gus.lever('spell', 'magic_ways_hearth|hearth_recall', 1, 8);
    await gus.to(394, 404); await gus.light(21); await gus.settled(); await gus.key('Digit9'); await stage.sleep(700); await gus.shot('hearth-none'); await gus.lever('home', 'Gus', 60, 60); await stage.sleep(700);
    const from = gus.at(); await gus.key('Digit9'); await gus.film('hearth-go', [1000, 4000, 7000]);
    for (let at = 0; at < 60 && gus.at().spaceId === from.spaceId; at += 1) { await gus.shot(`hearth-leaves-${String(at).padStart(2, '0')}`); await stage.sleep(250); } await gus.film('hearth-comes', [0, 300, 600, 900, 1300, 1800, 2600, 4000]); console.log('hearth', JSON.stringify(from), JSON.stringify(gus.at()));
  },
  /** Three doors to three lands in one picture, and how long a picture takes. */
  async three(stage) {
    const middle = stage.stones.get('middle')!, all = await Promise.all(['Ada', 'Bob', 'Cid'].map(name => stage.join(`${name}${tag}`))); await Promise.all(all.map(one => one.look(3)));
    for (const [at, one] of all.entries()) { await one.to(middle.tileX - 4 + at * 5, middle.tileY + 8); await one.light(21); } await Promise.all(all.map(one => one.settled()));
    const pace = `new Promise(done => { let last = performance.now(), left = 90; const all = [], next = now => { all.push(now - last); last = now; if (--left > 0) requestAnimationFrame(next); else done(all.slice(5).sort((a, b) => a - b)[42].toFixed(1)); }; requestAnimationFrame(next); })`;
    const before = await all[1]!.page.evaluate(pace); for (const [at, to] of ['ash', 'moss', 'half_buried'].entries()) await all[at]!.lever('door', to);
    await all[1]!.until('three doors', `(() => { const s = window.__orchardOverworld.travelStatus(); return s.doors.filter(door => door.entrance && door.opened + 30 < s.tick).length === 3; })()`, 40_000);
    await all[1]!.film('three', [0, 700, 1400]); console.log(`three: a picture every ${before} ms before, ${await all[1]!.page.evaluate(pace)} ms with three doors`);
  },
  /** Where the time of a picture goes with one, two and three doors, by night and by day. `TRAVEL_PROFILE=file` keeps a profile of the last. */
  async cost(stage) {
    const middle = stage.stones.get('middle')!, ada = await stage.join(`Ada${tag}`); await ada.look(3); await ada.to(middle.tileX + 1, middle.tileY + 8); await ada.light(21); await ada.settled(); await stage.sleep(3000);
    const pace = async (): Promise<string> => ada.page.evaluate(`new Promise(done => { let last = performance.now(), left = 60; const all = [], next = now => { all.push(now - last); last = now; if (--left > 0) requestAnimationFrame(next); else { all.splice(0, 5); all.sort((a, b) => a - b); done(all[27].toFixed(1) + '/' + all[49].toFixed(1)); } }; requestAnimationFrame(next); })`);
    // Times say little on a busy computer without a graphics card. What is asked of the canvas says more.
    await ada.page.evaluate(`(() => { const sum = window.__asked = {}, note = (name, area) => { const one = sum[name] ??= [0, 0]; one[0] += 1; one[1] += area; }, wrap = (proto, name, area) => { const old = proto[name]; proto[name] = function (...all) { note(proto.constructor.name.replace('RenderingContext', '') + '.' + name, area(all, this)); return old.apply(this, all); }; };
      const two = CanvasRenderingContext2D.prototype; wrap(two, 'drawImage', a => a.length === 9 ? a[7] * a[8] : a.length === 5 ? a[3] * a[4] : a[0].width * a[0].height); wrap(two, 'putImageData', a => a[0].width * a[0].height); wrap(two, 'getImageData', a => a[2] * a[3]); wrap(two, 'fillRect', a => a[2] * a[3]); wrap(two, 'fill', () => 0); wrap(two, 'createImageData', a => (a[0].width ?? a[0]) * (a[0].height ?? a[1]));
      const gl = WebGL2RenderingContext.prototype; for (const name of ['texImage2D', 'texSubImage2D', 'readPixels', 'drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) wrap(gl, name, a => name.startsWith('tex') ? (a.at(-1)?.width ?? 0) * (a.at(-1)?.height ?? 0) : 0); })()`);
    const whole = await stage.browser.newBrowserCDPSession(), cpu = async (): Promise<string> => {
      const spent = async (): Promise<Map<string, number>> => { const all = new Map<string, number>(); for (const { type, cpuTime } of (await whole.send('SystemInfo.getProcessInfo')).processInfo) if (type === 'renderer' || type === 'GPU') all.set(type, (all.get(type) ?? 0) + cpuTime); return all; };
      const from = await spent(), frames: number = await ada.page.evaluate('new Promise(done => { const end = performance.now() + 5000; let n = 0; const next = now => { n += 1; if (now < end) requestAnimationFrame(next); else done(n); }; requestAnimationFrame(next); })'), to = await spent();
      return `CPU per picture: ${[...to].map(([type, time]) => `${type} ${((time - (from.get(type) ?? 0)) * 1000 / frames).toFixed(1)}`).join(', ')} ms`;
    };
    const asked = async (): Promise<string> => ada.page.evaluate(`new Promise(done => { for (const key in window.__asked) delete window.__asked[key]; let left = 60; const next = () => { if (--left > 0) requestAnimationFrame(next); else done(Object.entries(window.__asked).map(([name, [calls, area]]) => name + ' ' + (calls / 60).toFixed(1) + 'x ' + (area / 60 / 1000).toFixed(0) + 'k').join(', ')); }; requestAnimationFrame(next); })`);
    console.log(`night, no door: ${await pace()} ms (middle/slow); ${await cpu()}; ${await asked()}`);
    for (const [at, to] of ['ash', 'moss', 'half_buried'].entries()) { await ada.to(middle.tileX - 4 + at * 5, middle.tileY + 8); await ada.lever('door', to); await stage.sleep(4000); console.log(`night, ${at + 1}: ${await pace()} ms; ${await cpu()}; ${await asked()}`); }
    const file = process.env['TRAVEL_PROFILE']; if (file) {
      const session = await ada.page.context().newCDPSession(ada.page); await session.send('Profiler.enable'); await session.send('Profiler.setSamplingInterval', { interval: 500 }); await session.send('Profiler.start'); await stage.sleep(4000);
      const { profile } = await session.send('Profiler.stop'); await writeFile(file, JSON.stringify(profile));
    }
    await ada.light(12); await stage.sleep(1500); console.log(`day, ${await cpu()}; ${await ada.page.evaluate('window.__orchardOverworld.travelStatus().doors.filter(door => door.entrance).length')} doors: ${await pace()} ms`);
  },
  /** The whole Portal as a player has it: pressed on the hotbar, a stone chosen, three seconds, the door, two go through.
   * `TRAVEL_DOOR=stone,hour`. */
  async portalspell(stage) {
    const [to = 'ash', hour = '22', screen = 'desktop'] = (process.env['TRAVEL_DOOR'] || 'ash,22').split(',') as [string?, string?, ('desktop' | 'phone')?], awake = new Set(['middle', 'moss', 'falls', to]), stone = stage.stones.get(to)!, middle = stage.stones.get('middle')!;
    const [kim, leo, mia] = await Promise.all([stage.join(`Kim${tag}`, screen), stage.join(`Leo${tag}`, screen), stage.join(`Mia${tag}`, screen)]); await Promise.all([kim, leo, mia].map(one => one.look(3)));
    await kim.lever('bag', 'staff_orb', 1, 4); await kim.lever('bag', 'arcane_essence', 9, 5); await kim.lever('spell', 'magic_ways_portal|portal', 1, 8); for (const id of awake) await kim.lever('woken', id);
    await kim.to(middle.tileX + 6, middle.tileY + 7); await leo.to(middle.tileX + 9, middle.tileY + 8); await mia.to(stone.tileX + 2, stone.tileY + 3); await Promise.all([kim, leo, mia].map(one => one.light(Number(hour))));
    await kim.key('KeyD', 40); await stage.sleep(700); await Promise.all([kim, leo, mia].map(one => one.settled())); await kim.key('Digit9'); await stage.sleep(700); console.log(JSON.stringify(await kim.status()), await kim.page.evaluate('document.activeElement?.className + " | " + [...document.querySelectorAll(".machine-overlay")].map(e => e.className + e.hidden).join()')); 
    const name = `${to}-${hour}${screen === 'phone' ? '-phone' : ''}`, rows = [...stage.stones.keys()].filter(id => awake.has(id)); for (let at = 0; at <= rows.indexOf(to); at += 1) await kim.key('Tab');
    await kim.shot(`portal-${name}-window`); await kim.key('Enter');
    const early = [300, 1200, 2100, 2700, 2950, 3150, 3350, 3600, 3900, 4400, 5200]; await Promise.all([kim.film(`portal-${name}-cast`, early), leo.film(`portal-${name}-cast-seen`, early), mia.film(`portal-${name}-cast-far`, [2700, 3350, 3900, 5200])]);
    await leo.until('the door', 'window.__orchardOverworld.travelStatus().doors.some(door => door.opened + 30 < window.__orchardOverworld.travelStatus().tick)', 30_000); await Promise.all([kim.shot(`portal-${name}-open`), leo.shot(`portal-${name}-open-seen`), mia.shot(`portal-${name}-open-far`)]);
    await leo.key('KeyE'); const steps = [120, 300, 500, 700, 900, 1200, 1800, 2600]; await Promise.all([leo.film(`portal-${name}-guest`, steps), mia.film(`portal-${name}-guest-out`, steps)]); console.log(JSON.stringify(await leo.status()), JSON.stringify(leo.at()));
    await kim.shot(`portal-${name}-stands`); await kim.until('the warning', 'window.__orchardOverworld.travelStatus().doors.every(door => door.closes - 110 < window.__orchardOverworld.travelStatus().tick)', 60_000); await kim.film(`portal-${name}-shut`, [0, 1500, 3000, 4000, 5000]); await kim.until('the end', 'window.__orchardOverworld.travelStatus().doors.every(door => door.closes - 12 < window.__orchardOverworld.travelStatus().tick)', 60_000); await kim.film(`portal-${name}-gone`, [0, 150, 300, 450, 600, 750, 900, 1100, 1300, 1600, 2000, 2600]); console.log(JSON.stringify(kim.at()));
  },
  /** A memory stone from one end to the other: Mark at the sand stone, Recall from the middle, refusals, fill and wipe at a lodestone.
   * `TRAVEL_MEMORY=hour,screen`. */
  async memory(stage) {
    const [hour = '12', screen = 'desktop'] = (process.env['TRAVEL_MEMORY'] || '12').split(',') as [string?, ('desktop' | 'phone')?], sand = stage.stones.get('half_buried')!, middle = stage.stones.get('middle')!;
    const [nia, oli] = await Promise.all([stage.join(`Nia${tag}`, screen), stage.join(`Oli${tag}`)]); await Promise.all([nia, oli].map(one => one.look(3)));
    await nia.lever('bag', 'staff_orb', 1, 4); await nia.lever('bag', 'arcane_essence', 9, 5); await nia.lever('spell', 'magic_ways_mark|recall', 1, 7); await nia.lever('spell', 'magic_ways_mark|mark', 1, 8); for (const id of ['middle', 'half_buried']) await nia.lever('woken', id);
    const name = `memory-${hour}${screen === 'phone' ? '-phone' : ''}`, own = async (): Promise<string> => JSON.stringify(await nia.page.evaluate('window.__orchardOverworld.travelStatus()'));
    await nia.to(sand.tileX + 6, sand.tileY + 4); await oli.to(sand.tileX + 9, sand.tileY + 5); await Promise.all([nia, oli].map(one => one.light(Number(hour)))); await Promise.all([nia, oli].map(one => one.settled()));
    await nia.key('Digit9'); await stage.sleep(700); await nia.shot(`${name}-none`); await nia.key('Escape'); await nia.lever('bag', 'memory_stone', 1, 6); await stage.sleep(400);
    await nia.key('Digit9'); await stage.sleep(700); await nia.shot(`${name}-mark-window`); await nia.key('Tab'); await nia.key('Enter');
    const moments = [400, 1200, 2000, 2700, 3000, 3300, 3700, 4400]; await Promise.all([nia.film(`${name}-mark`, moments), oli.film(`${name}-mark-seen`, moments)]); console.log('marked', await own());
    await oli.to(middle.tileX + 8, middle.tileY + 8); await nia.to(middle.tileX + 5, middle.tileY + 7); await Promise.all([nia, oli].map(one => one.settled())); await stage.sleep(500);
    await nia.key('Digit8'); await stage.sleep(700); await nia.shot(`${name}-recall-window`); await nia.key('Tab'); await nia.key('Enter');
    const long = [500, 1500, 2500, 3500, 4500, 5400, 5900, 6200, 6500, 6900, 7400, 8200, 9200]; await Promise.all([nia.film(`${name}-recall`, long), oli.film(`${name}-recall-seen`, long)]); console.log('back', JSON.stringify(nia.at()), await own());
    await nia.key('Digit8'); await stage.sleep(700); await nia.shot(`${name}-rest`); if (await nia.page.evaluate(`document.querySelector('.machine-overlay:not([hidden])') !== null`)) await nia.key('Escape');
    await nia.lever('bag', 'arcane_essence', 9, 5); await beside(stage, nia, 'half_buried'); await stage.sleep(300); await nia.key('KeyE'); await stage.sleep(800); await nia.shot(`${name}-lodestone`);
    // Fill, then Wipe, which asks once more: the buttons of the stone come after those of the journeys.
    const cells = async (): Promise<string> => JSON.stringify(await nia.page.evaluate('window.__orchardOverworld.travelStatus().word')); for (let at = 0; at < Number(process.env['TRAVEL_TABS'] ?? 1); at += 1) await nia.key('Tab');
    await nia.key('Enter'); await stage.sleep(700); await nia.shot(`${name}-filled`); await nia.key('Tab'); await nia.key('Enter'); await stage.sleep(400); await nia.shot(`${name}-sure`); await nia.key('Enter'); await stage.sleep(700); await nia.shot(`${name}-wiped`); console.log(await cells());
  },
  /** The stones in the bag with their labels, and the skill in its window. */
  async stonebag(stage) {
    const pia = await stage.join(`Pia${tag}`); await pia.look(3); for (const [at, kind] of ['memory_stone', 'memory_stone_home', 'memory_stone_desert', 'memory_stone_forest', 'memory_stone_falls', 'memory_stone_ash', 'memory_stone_worn'].entries()) await pia.lever('bag', kind, 1, at);
    await pia.lever('skill', 'magic', 60_000); await pia.lever('spell', 'magic_ways_mark|mark', 1, 8); await stage.sleep(500); await pia.settled(); await stage.sleep(1500); await pia.key('KeyI'); await stage.sleep(1500); await pia.shot('bag');
    const at = (process.env['TRAVEL_HOVER'] ?? '').split(',').map(Number); if (at.length === 2) { await pia.page.mouse.move(at[0]!, at[1]!); await stage.sleep(700); await pia.shot('bag-label'); }
    await pia.key('Escape'); await pia.key('KeyK'); await stage.sleep(900); const press = async (x: number, y: number): Promise<void> => { await pia.page.mouse.move(x, y); await pia.page.mouse.down(); await stage.sleep(60); await pia.page.mouse.up(); await stage.sleep(700); };
    await press(295, 60); await pia.shot('skills'); for (const [i, at] of (process.env['TRAVEL_PRESS'] ?? '').split(';').filter(Boolean).entries()) { const [x = 0, y = 0] = at.split(',').map(Number); await press(x, y); await pia.shot(`skills-${i}`); }
  },
  /** The furniture of the mage tower in one's own house: every piece can be put down, and gem dust gives one another style. */
  async tower(stage) {
    const ivy = await atHome(stage, 'Ivy'), pieces = [...bootstrapContentRegistry().objects.keys()].filter(id => id.startsWith('object:furniture_tower_') && bootstrapContentRegistry().objects.get(id as never)!.components.placement).map(id => id.slice(7));
    const refused: string[] = []; let house = 0; await ivy.lever('put', 'furniture_townhouse_side_table');
    for (const piece of pieces) try { await ivy.lever('put', piece); } catch {
      // This house is full: a picture of it, then the next.
      await stage.sleep(500); await ivy.shot(`tower-all-${house += 1}`); await ivy.lever('clear'); await ivy.lever('put', 'furniture_townhouse_side_table'); try { await ivy.lever('put', piece); } catch (error) { refused.push(`${piece}: ${String(error).slice(0, 160)}`); }
    }
    await stage.sleep(500); await ivy.shot(`tower-all-${house + 1}`); console.log(`${pieces.length} pieces, refused: ${refused.join('; ') || 'none'}`);
  },
  /** All floors of the mage tower, up and down its stairs with the E key, with a picture of every room. */
  async towerfloors(stage) {
    const una = await stage.join(`Una${tag}`), space = (name: string) => bootstrapContentRegistry().spaces.get(`space:mage_tower_${name}`)!.spaceId; await una.look(2); await una.settled();
    const stand = async (name: string, x: number, y: number) => { await una.lever('space', `space:mage_tower_${name}`, x, y); await una.until(name, `window.__orchardOverworld.snapshot().player?.spaceId === ${space(name)} || ${una.at()?.spaceId === space(name)}`, 20_000); await stage.sleep(1500); await una.settled(); };
    const takes = async (to: string) => { for (let presses = 0; una.at()?.spaceId !== space(to); presses += 1) {
      if (presses === 15) { await una.shot('floor-stuck'); throw new Error(`no way to ${to}: ${JSON.stringify(await una.page.evaluate(`(() => { const s = window.__orchardOverworld.snapshot(); return { player: s.player && [s.player.spaceId, s.player.x, s.player.y], portals: [...s.portals].filter(p => p.fromSpace > 65500).map(p => [p.id, p.kind, p.fromSpace, p.fromTileX, p.fromTileY]) }; })()`))}`); }
      await una.key('KeyE'); await stage.sleep(900);
    } await stage.sleep(4000); await una.settled(); console.log(`to ${to}: ${JSON.stringify(una.at())}`); };
    await stand('ground', 17, 7); await una.shot('floor-ground-stairs'); await takes('cellar'); await una.shot('floor-cellar'); await takes('ground');
    await stand('ground', 27, 7); await takes('first'); await una.shot('floor-first'); await takes('ground'); await takes('first');
    await stand('first', 23, 8); await takes('second'); await una.shot('floor-second'); await takes('first'); await takes('second');
    await stand('second', 18, 8); await takes('observatory'); await una.shot('floor-observatory'); await takes('second');
    await una.page.evaluate('window.__orchardOverworld.setInterfaceHidden(true)');
    for (const [name, room, x, y] of [['cellar', 'vault', 9, 13], ['cellar', 'work-room', 20, 13], ['first', 'scriptorium', 12, 12], ['first', 'enchanting', 32, 14], ['second', 'red-study', 6, 11], ['second', 'violet-study', 27, 11], ['observatory', 'dome', 12, 13]] as const) { await stand(name, x, y); await una.shot(`room-${room}`); }
  },
  /** The two dark halls: in from the test ground, from one to the other by the stairs, and every room of both. */
  async darkhalls(stage) {
    const vera = await stage.join(`Vera${tag}`), registry = bootstrapContentRegistry(), id = (name: string) => registry.spaces.get(`space:${name}`)!.spaceId; await vera.look(2); await vera.settled();
    const stand = async (name: string, x: number, y: number) => { await vera.lever('space', `space:${name}`, x, y); await vera.until(name, `${vera.at()?.spaceId === id(name)} || window.__orchardOverworld.snapshot().player?.spaceId === ${id(name)}`, 20_000); await stage.sleep(5000); await vera.settled(); };
    const takes = async (to: string) => { for (let presses = 0; vera.at()?.spaceId !== id(to); presses += 1) { if (presses === 15) throw new Error(`no way to ${to}`); await vera.key('KeyE'); await stage.sleep(900); } await stage.sleep(4000); await vera.settled(); console.log(`to ${to}: ${JSON.stringify(vera.at())}`); };
    await stand('debug_flat', 22, 13); await takes('grave_light_hall'); await vera.shot('dark-grave-arrival'); await vera.key('KeyS', 450); await takes('debug_flat');
    await stand('debug_flat', 24, 13); await takes('frost_light_hall'); await vera.key('KeyS', 450); await takes('debug_flat');
    await stand('grave_light_hall', 27, 7); await takes('frost_light_hall'); await takes('grave_light_hall');
    await vera.page.evaluate('window.__orchardOverworld.setInterfaceHidden(true)');
    for (const style of ['grave', 'frost']) for (const [room, x, y] of [['library', 10, 13], ['hall', 21, 15], ['rite-room', 33, 13]] as const) { await stand(`${style}_light_hall`, x, y); await vera.shot(`dark-${style}-${room}`); }
  },
  /** Every dark piece a player can build, in one house, in all three styles. */
  async darkpieces(stage) {
    const mor = await atHome(stage, 'Mor');
    for (const [piece, x, y] of [['web_left', 16, 2], ['chains', 17, 2], ['skull_niche', 19, 2], ['torn_banner', 21, 2], ['pale_portrait', 22, 2], ['rune_stone', 23, 2], ['web_right', 25, 2], ['coffin_standing', 16, 3], ['shroud_statue', 18, 3], ['grave_altar', 21, 3], ['hourglass', 24, 3],
      ['coffin_open', 16, 7], ['reading_ribs', 18, 8], ['bone_orrery', 21, 8], ['brazier', 24, 7], ['raven', 25, 10], ['soul_jar', 16, 11], ['bone_heap', 18, 12], ['black_candles', 23, 10], ['dead_plant', 25, 12]] as const) await mor.lever('put', `furniture_tower_${piece}`, x, y);
    await mor.lever('indoors', '', 20, 10); await mor.look(3); await stage.sleep(4000); await mor.page.evaluate('window.__orchardOverworld.setInterfaceHidden(true)');
    for (const style of ['tower', 'grave', 'frost']) { await mor.lever('restyle', style); await stage.sleep(1500); await mor.shot(`dark-pieces-${style}`); }
  },
  /** One room of it, in all three styles. The first desk is tinted by hand: sapphire dust in the hand, F at the desk. */
  async towerstyles(stage) {
    const ivy = await atHome(stage, 'Isa'); await ivy.look(2);
    for (const [piece, x, y] of [['bookcase', 17, 3], ['bottle_case', 24, 3], ['banner', 19, 2], ['star_chart', 20, 2], ['banner', 22, 2], ['rune_lamp', 23, 2], ['throne', 20, 4], ['guild_desk', 20, 6], ['candelabrum', 25, 5],
      ['orrery', 24, 9], ['skull_candles', 16, 6], ['reading_table', 18, 11], ['chair_up', 18, 12], ['globe', 25, 11], ['lectern', 16, 12], ['crystal_cluster', 24, 12]] as const) await ivy.lever('put', `furniture_tower_${piece}`, x, y);
    await ivy.lever('hotbar', 'sapphire_dust', 3, 6); await ivy.lever('indoors', '', 21, 8); await stage.sleep(1200); await ivy.key('KeyW', 500); await ivy.key('Digit7'); await stage.sleep(500);
    const styles = `[...window.__orchardOverworld.snapshot().placeables.values()].filter(row => row.kind.includes('tower_')).map(row => JSON.parse(row.stateJson).style ?? 'tower').filter(style => style === 'frost').length`;
    await ivy.key('KeyF'); await ivy.until('tinted', `${styles} === 1`, 5000); await stage.sleep(400); await ivy.shot('tower-room-one-tinted');
    // Once more on the same desk changes nothing, and uses nothing up.
    await ivy.key('KeyF'); await stage.sleep(700); console.log(`dust left: ${String(await ivy.page.evaluate(`window.__orchardOverworld.snapshot().playerCells.find(row => row.itemKind === 'sapphire_dust')?.quantity`))} of 3`);
    await ivy.lever('indoors', '', 22, 8); await ivy.look(3); await ivy.page.evaluate('window.__orchardOverworld.setInterfaceHidden(true)');
    for (const style of ['tower', 'grave', 'frost']) { await ivy.lever('restyle', style); await stage.sleep(1200); await ivy.shot(`tower-room-${style}`); }
  },
  /** The talk window with a quest that has letters of its own: `TRAVEL_QUEST=file` (one definition, or a list with the quest in it) is put live and asked about at its giver.
   * Among the answers may stand things to do: `bag:wood:4`, `spell:magic_ways_blink|blink:1:8`, `blink:3`, `go:20:0` (tiles from the giver's home), `back`, `close` and `ask`.
   * `TRAVEL_SCREEN=phone` shows it on a phone, `TRAVEL_TALK=npc,1,2,…` speaks to somebody else and presses these answers. */
  async talk(stage) {
    const file = JSON.parse(await readFile(process.env['TRAVEL_QUEST']!, 'utf8')), entries = [file].flat() as { readonly id: string; readonly kind: string; readonly giver: string }[], quest = entries.find(({ kind }) => kind === 'quest')!, screen = (process.env['TRAVEL_SCREEN'] || 'desktop') as Screen;
    const [npc = quest.giver, ...presses] = (process.env['TRAVEL_TALK'] || quest.giver).split(','), name = `talk-${screen}`, kim = await stage.join(`Kim${tag}`, screen);
    if (!await kim.page.evaluate(`window.__orchardOverworld.snapshot().content.registry.quests.has('${quest.id}')`)) {
      const revision = BigInt(await kim.page.evaluate('String(window.__orchardOverworld.snapshot().content.head.revision)') as string);
      await stage.owner.world.connection.reducers.publishContentChangeSet({ packId: 'live', expectedRevision: revision, clientMutationId: `travel-talk-${tag}`, upserts: JSON.stringify(entries.map(entry => ({ id: entry.id, kind: entry.kind, json: JSON.stringify(entry) }))), deletes: '[]', note: 'A quest to look at' });
      await kim.until('quest', `window.__orchardOverworld.snapshot().content.registry.quests.has('${quest.id}')`);
    }
    // People are only told of near where they are.
    const { tileX, tileY } = await kim.page.evaluate(`window.__orchardOverworld.snapshot().content.registry.npcs.get('${npc}').home`) as { tileX: number; tileY: number };
    const beside = async (x: number, y: number): Promise<void> => { for (const [dx, dy] of [[0, 2], [2, 0], [-2, 0], [0, -2], [1, 1], [-1, 1], [-1, -1], [1, -1], [3, 0], [-3, 0]] as const) try { await kim.to(x + dx, y + dy); return; } catch (error) { if (dx === -3) throw error; } };
    await beside(tileX, tileY); await kim.until('person', `[...window.__orchardOverworld.snapshot().npcs.values()].length > 0`);
    const person = await kim.page.evaluate(`(() => { const { content, npcs } = window.__orchardOverworld.snapshot(), id = BigInt(content.registry.npcs.get('${npc}').runtimeId), all = [...npcs.values()], one = all.find(row => row.id === id); return one && { id: String(id), x: Math.floor(one.x / 256), y: Math.floor(one.y / 256) }; })()`) as { id: string; x: number; y: number } | undefined;
    if (person === undefined) throw new Error(`nobody called ${npc}`);
    await beside(person.x, person.y);
    await kim.look(3); await kim.light(12); await stage.sleep(600); await kim.shot(`${name}-sign`);
    const talk = async (): Promise<void> => { await kim.page.evaluate(`window.__orchardOverworld.interactNpc(${person.id}n)`); await kim.until('talk', 'window.__orchardOverworld.snapshot().questTalk !== null'); await stage.sleep(4000); }; // The words are written one by one; a number pressed before only shows them all.
    await talk(); await kim.shot(`${name}-0`);
    for (const [at, press] of presses.entries()) {
      const [what = '', kind = '', count = '1', slot = '4'] = press.split(':');
      if (what === 'bag' || what === 'spell') await kim.lever(what, kind, Number(count), Number(slot));
      else if (what === 'close') { await kim.key('Escape'); await stage.sleep(500); }
      else if (what === 'ask') await talk();
      else if (what === 'blink') { await kim.key('Digit9'); await kim.point(Number(kind), 0); await stage.sleep(2500); }
      else if (what === 'go') await kim.to(tileX + Number(kind), tileY + Number(count));
      else if (what === 'back') await beside(person.x, person.y);
      else { await kim.key(`Digit${what}`); await stage.sleep(3500); }
      await stage.sleep(300); await kim.shot(`${name}-${at + 1}`);
      console.log(press, await kim.page.evaluate(`JSON.stringify(window.__orchardOverworld.snapshot().questTalk, (_, value) => typeof value === 'bigint' ? String(value) : value)?.slice(0, 500)`));
    }
  },
};
