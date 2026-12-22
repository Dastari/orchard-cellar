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
  /** Blink over open ground, and against a wall: `TRAVEL_BLINK=x,y` is where it starts. */
  async blinkspell(stage) {
    const [x = 392, y = 404] = (process.env['TRAVEL_BLINK'] ?? '').split(',').map(Number), fay = await stage.join(`Fay${tag}`); await fay.look(3);
    await fay.lever('bag', 'staff_orb', 1, 4); await fay.lever('spell', 'magic_ways_blink|blink', 1, 8); await fay.to(x, y); await fay.light(12); await stage.sleep(600); await fay.shot('blink-bar');
    const from = fay.at(); await fay.key('Digit9'); await fay.point(3, 0); await fay.film('blink-go', [60, 160, 260, 380, 520, 700, 1000]); console.log('blink', JSON.stringify(from), JSON.stringify(fay.at()));
  },
  /** Home from the island, and what the traveller is told there. */
  async hearthspell(stage) {
    const gus = await stage.join(`Gus${tag}`); await gus.look(3); await gus.lever('bag', 'staff_orb', 1, 4); await gus.lever('spell', 'magic_ways_hearth|hearth_recall', 1, 8);
    await gus.to(394, 404); await gus.light(21); await gus.key('Digit9'); await stage.sleep(700); await gus.shot('hearth-none'); await gus.lever('home', 'Gus', 60, 60); await stage.sleep(700);
    const from = gus.at(); await gus.key('Digit9'); await gus.film('hearth-go', [1000, 4000, 7000, 7700, 8000, 8300, 8600, 9000, 9600, 10500]); console.log('hearth', JSON.stringify(from), JSON.stringify(gus.at()));
  },
};
