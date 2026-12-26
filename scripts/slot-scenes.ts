import { writeFile } from 'node:fs/promises';
import type { Stage, Traveller } from './travel-connected.js';

/** The bar, the bag and the touch controls in the running game, with spells and scrolls that rest by the world's clock. `SLOTS_AT=x,y` is where the player stands. */
const [x, y] = (process.env['SLOTS_AT'] ?? '394,404').split(',').map(Number) as [number, number], tag = Date.now().toString(36).slice(-4);
const BAR = [['sword', 1], ['iron_pickaxe', 1], ['iron_axe', 1], null, null, null, ['mend_scroll', 5], ['warm_breeze_scroll', 12], ['apple', 32], null] as const;
const SPELLS = [['magic_ways_blink|blink', 3], ['magic_wisp_ward|ward', 4], ['magic_wisp_mend|mend', 5]] as const;

async function ready(stage: Stage, name: string, screen: Parameters<Stage['join']>[1], hours: number): Promise<Traveller> {
  const who = await stage.join(`${name}${tag}`, screen, undefined, screen === 'large' ? page => page.addInitScript(`localStorage.setItem('orchard.interface.size', '3')`) : undefined); await who.look(3); await who.lever('coins', '', 1_234_567); await who.lever('bag', 'staff_orb', 1, 0);
  for (const [slot, row] of BAR.entries()) await who.lever('hotbar', row?.[0] ?? 'apple', row?.[1] ?? 0, slot);
  for (const [slot, [item, count]] of ([['moon_powder', 24], ['wood', 99], ['stone', 64], ['coal', 40], ['iron_ore', 17], ['apple', 8], ['egg', 12], ['calm_scroll', 3], ['iron_hoe', 1], ['watch', 1]] as const).entries()) await who.lever('bag', item, count, slot + 1);
  for (const [spell, slot] of SPELLS) await who.lever('spell', spell, 1, slot);
  // An animal or an earlier traveller may stand there: then a few steps to the right.
  for (let nth = 0, side = 0; ; nth += 1) try { await who.to(x + side, y); break; } catch (error) { if (nth > 12 || !/stale|blocked/.test(String(error))) throw error; if (String(error).includes('blocked')) side += 1; }
  await who.light(hours); await who.settled(); await stage.sleep(1200); return who;
}
/** Presses the key of a spell and points at the ground beside the player; a scroll is taken in the hand and read first. */
async function cast(stage: Stage, who: Traveller, digit: string, scroll = false, wait = 1500): Promise<void> {
  await who.key(digit); await stage.sleep(400); if (scroll) { await who.key('KeyF'); await stage.sleep(400); }
  await who.point(1, 1); await stage.sleep(wait);
}

/** Runs in the page: what the screen shows around the bar, every other tick of the world for thirteen seconds of its time. */
const BAR_FILM = `new Promise(done => {
  const film = [], tick = () => window.__orchardOverworld.travelStatus().tick, first = tick(), end = performance.now() + 70000; let last = -9;
  const look = () => {
    const now = tick();
    if (now - last >= 2) {
      last = now; const sheet = document.createElement('canvas'), pen = sheet.getContext('2d'); sheet.width = 970; sheet.height = 275;
      for (const layer of document.querySelectorAll('canvas')) { const box = layer.getBoundingClientRect(); if (box.width > 900) pen.drawImage(layer, box.x - 505, box.y - 805, box.width, box.height); }
      film.push({ tick: now, sheet });
    }
    if (now - first < 260 && performance.now() < end) requestAnimationFrame(look); else done(film.map(({ tick, sheet }) => ({ tick, picture: sheet.toDataURL('image/png') })));
  };
  requestAnimationFrame(look);
})`;

export const SLOT_SCENES: Readonly<Record<string, (stage: Stage) => Promise<void>>> = {
  /** The bar and the bag by day and at night. */
  async slots(stage) {
    for (const [name, hours] of [['day', 12], ['night', 23]] as const) {
      const who = await ready(stage, name === 'day' ? 'Ada' : 'Bo', 'large', hours); await who.shot(`bar-${name}`);
      await who.key('KeyI'); await stage.sleep(900); await who.shot(`bag-${name}`); await who.key('Escape');
    }
  },
  /** Two spells and a scroll that rest at different times. Then a film of the bar alone; each picture carries the tick of the world, because a busy host runs slower than real time. */
  async rests(stage) {
    const who = await ready(stage, 'Cy', 'large', 12); await cast(stage, who, 'Digit8', true, 3000); await cast(stage, who, 'Digit5', false, 2500); await cast(stage, who, 'Digit4'); await who.shot('rests-whole');
    const film = await who.page.evaluate(BAR_FILM) as readonly { readonly tick: number; readonly picture: string }[];
    for (const { tick, picture } of film) await writeFile(`${stage.out}/rest-${String(Math.round(tick)).padStart(9, '0')}.png`, Buffer.from(picture.split(',')[1]!, 'base64'));
  },
  /** The same on a phone, upright and on its side. */
  async slotsphone(stage) {
    for (const [name, screen] of [['side', 'phone'], ['tall', 'tall']] as const) { const who = await ready(stage, name === 'side' ? 'Di' : 'Eli', screen, 12); await who.shot(`phone-${name}`); }
  },
};
