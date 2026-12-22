import type { Stage, Traveller } from './travel-connected.js';

/** What can be looked at in the disposable world; each scene leaves pictures behind. */
const tag = Date.now().toString(36).slice(-4);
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
};
