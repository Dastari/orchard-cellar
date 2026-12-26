import { BRASS, widthOf } from './brush.js';
import type { DelveOwnedView } from './model.js';
import { bossBar, deed, DOORS, ember, emblem, embersWord, onRope, sign, slab, torches, track, type BossBar, type DoorKind, type Pointing } from './pieces.js';
import type { DelveUi } from './ui.js';

/** What stays on the screen during a run. Rooms and waves count from one. */
export interface DelveRunModel {
  readonly room: number; /** What the ground is called. */ readonly place?: string; readonly embers: number; /** What was found, and keys. */ readonly finds?: readonly DelveFindView[]; readonly keys?: number; readonly boons: readonly DelveOwnedView[];
  /** Null when nothing comes in waves here. */
  readonly wave: readonly [now: number, all: number] | null;
  /** Said instead of the room's number. */
  readonly words: string | null;
  readonly boss: BossBar | null;
  readonly doors: readonly DelveDoorView[];
}
/** `safe`: brought to a stair. `loose`: lost when the player falls. */
export interface DelveFindView { readonly itemKind: string; readonly safe: number; readonly loose: number }
export interface DelveDoorView { readonly slot: number; readonly kind: DoorKind; readonly side: 'north' | 'east' | 'west';
  /** The middle of the gap in the wall, in design pixels of the window. */
  readonly x: number; readonly y: number; readonly near: boolean }
interface Box { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
/** The game's own things that ours must keep clear of, in design pixels. */
export interface DelveRoom {
  /** The place name (with the effects under it) in the left corner and the map in the right one. */
  readonly ribbonRight: number; readonly ribbonBottom: number; readonly mapLeft: number; readonly mapBottom: number;
  /** The player's bars over the hotbar. */
  readonly bars: Box;
  /** Everything else: the frame of the target, hotbar, purse, round buttons, thumb controls. */
  readonly taken: readonly Box[];
}
export interface RunDeeds { readonly enter: (slot: number) => void; readonly face: (c: DelveUi, x: number, y: number, s: number) => void }

const WIDE = 440;
export type RunForm = 'wide' | 'stacked' | 'long';
/** Between the place name and the map where there is room, as a long thin plate on a lying phone, else under the name. */
export function runForm(c: Pick<DelveUi, 'width' | 'height'>, room: DelveRoom): RunForm {
  const gap = room.mapLeft - room.ribbonRight;
  return gap >= WIDE + 16 && c.height >= 500 ? 'wide' : gap >= 390 && c.height < 500 ? 'long' : 'stacked';
}
/** Where the plate of the run begins, and how far the bar of a guardian reaches out on either side of it. */
const plateLeft = (clear: DelveRoom): number => Math.round((clear.ribbonRight + clear.mapLeft - WIDE) / 2), BOSS_BEYOND = 40;
/** In a wide window the boons fill the empty corner at the top left, six to a row: over the chat, beside the plate and
 * the bar of a guardian. Beside the player's bars stands the frame of the target, which they must never cover. */
export function boonCorner(clear: DelveRoom, count: number): readonly Box[] {
  const per = Math.max(1, Math.min(6, Math.floor((plateLeft(clear) - BOSS_BEYOND - 8) / 46))), top = clear.ribbonBottom + 8;
  return Array.from({ length: count }, (_, n) => ({ x: 8 + n % per * 46, y: top + Math.floor(n / per) * 46, w: 40, h: 40 }));
}
export function runHud(c: DelveUi, model: DelveRunModel, clear: DelveRoom, deeds: RunDeeds): void {
  const form = runForm(c, clear), { boss } = model, taken: Box[] = [...clear.taken, clear.bars], face = (x: number, y: number, s: number): void => deeds.face(c, x, y, s);
  let top: number;
  if (form === 'wide') {
    const x = plateLeft(clear); slab(c, x, 8, WIDE, 58); track(c, x + 14, 12, 268, onRope(model.room), { here: true });
    c.say(x + 16, 44, model.words ?? `Room ${model.room}${model.place === undefined ? '' : `, ${model.place}`}`); if (model.wave && model.words === null) torches(c, x + 178, 40, ...model.wave, true);
    c.fill(x + 298, 16, 1, 42, '#8a5a30'); ember(c, x + 312, 24, 26); c.say(x + 346, 24, String(model.embers), { face: 'title', colour: BRASS }); c.say(x + 346, 44, embersWord(model.embers), { colour: '#e8b88a' });
    taken.push({ x, y: 8, w: WIDE, h: 58 }); top = 74;
    if (boss) { bossBar(c, x - BOSS_BEYOND, 82, WIDE + 2 * BOSS_BEYOND, boss, false, face); taken.push({ x: x - BOSS_BEYOND, y: 82, w: WIDE + 2 * BOSS_BEYOND, h: 66 }); }
  } else if (form === 'long') {
    top = 48;
    if (boss) { const w = Math.min(366, clear.mapLeft - clear.ribbonRight - 16), x = Math.round((clear.ribbonRight + clear.mapLeft - w) / 2); bossBar(c, x, 6, w, boss, true, face); taken.push({ x, y: 6, w, h: 46 }); top = 60; } else {
      const x = Math.round((clear.ribbonRight + clear.mapLeft - 380) / 2); slab(c, x, 6, 380, 34); track(c, x + 6, 8, 214, onRope(model.room), { here: true });
      if (model.wave && model.words === null) torches(c, x + 230, 13, ...model.wave, false); ember(c, x + 314, 13, 20); c.say(x + 339, 18, String(model.embers), { face: 'bold', colour: BRASS }); taken.push({ x, y: 6, w: 380, h: 34 });
    }
  } else {
    const y = clear.ribbonBottom + 6, w = Math.min(244, Math.max(200, clear.mapLeft - 12)); slab(c, 6, y, w, 54); track(c, 12, y, w - 12, onRope(model.room), { here: true });
    c.say(16, y + 32, model.words !== null && widthOf(model.words) <= w - 74 ? model.words : `Room ${model.room}`); if (model.wave && model.words === null) torches(c, 82, y + 28, ...model.wave, false); ember(c, w - 54, y + 27, 20); c.say(w - 30, y + 32, String(model.embers), { face: 'bold', colour: BRASS });
    top = y + 60; taken.push({ x: 6, y, w, h: 54 });
  }
  // the boons you carry
  if (form === 'wide') {
    const places = boonCorner(clear, model.boons.length); model.boons.forEach((boon, n) => emblem(c, places[n]!.x, places[n]!.y, boon.picture, 40, { count: boon.count })); if (places.length > 0) taken.push({ x: 8, y: places[0]!.y, w: Math.max(...places.map(place => place.x)) + 32, h: places.at(-1)!.y - places[0]!.y + 40 });
  } else if (form === 'long') {
    const y0 = Math.max(44, clear.ribbonBottom + 4); model.boons.forEach((boon, n) => emblem(c, 6 + Math.floor(n / 5) * 36, y0 + n % 5 * 36, boon.picture, 32, { count: boon.count })); if (model.boons.length > 0) taken.push({ x: 6, y: y0, w: model.boons.length > 5 ? 68 : 32, h: Math.min(5, model.boons.length) * 36 });
  } else {
    const per = Math.max(4, Math.floor((clear.mapLeft - 8) / 36)); model.boons.forEach((boon, n) => emblem(c, 6 + n % per * 36, top + Math.floor(n / per) * 36, boon.picture, 32, { count: boon.count })); const lines = Math.ceil(model.boons.length / per); if (lines > 0) taken.push({ x: 6, y: top, w: Math.min(per, model.boons.length) * 36, h: lines * 36 }); top += lines * 36;
    if (boss) { const y = Math.max(top + 6, clear.mapBottom > 0 && c.width < 500 ? clear.mapBottom + 6 : 0); bossBar(c, 14, y, c.width - 28, boss, true, face); taken.push({ x: 14, y, w: c.width - 28, h: 46 }); }
  }
  const box = finds(c, model, form, top); if (box !== null) taken.push(box);
  doorSigns(c, model.doors, clear, taken, form === 'wide', deeds);
}
/** What was found: safe in brass, what is still at stake in red with a plus. */
function finds(c: DelveUi, model: DelveRunModel, form: RunForm, top: number): Box | null {
  const list = model.finds ?? [], keys = model.keys ?? 0, all = list.length + (keys > 0 ? 1 : 0);
  if (all === 0) return null;
  const step = 58, per = form === 'wide' ? 8 : 4, columns = Math.min(per, all), w = columns * step + 12, h = Math.ceil(all / per) * 40 + 8;
  const x = form === 'wide' ? Math.round((c.width - w) / 2) : 6, y = form === 'wide' && model.boss !== null ? 154 : top + 4;
  slab(c, x, y, w, h);
  let n = 0;
  const cell = (): readonly [number, number] => { const at = [x + 8 + n % per * step, y + 6 + Math.floor(n / per) * 40] as const; n += 1; return at; };
  if (keys > 0) { const [a, b] = cell(); c.pixels('delve-key', a + 4, b + 4, 24, 24, keyAt); c.say(a + 34, b + 12, String(keys), { face: 'bold', colour: BRASS }); }
  for (const find of list) {
    const [a, b] = cell(); c.figures.item(c, find.itemKind, a, b, 32);
    if (find.safe > 0) c.say(a + 34, b + (find.loose > 0 ? 4 : 12), String(find.safe), { face: 'bold', colour: BRASS });
    if (find.loose > 0) c.say(a + 34, b + (find.safe > 0 ? 19 : 12), `+${find.loose}`, { face: 'bold', colour: '#ff9a80' });
  }
  return { x, y, w, h };
}
function keyAt(i: number, j: number): string | null {
  const bow = Math.hypot(i - 6.5, j - 12), shaft = i >= 11 && i <= 22 && j >= 10 && j <= 13, bit = (i === 17 || i === 18 || i === 21 || i === 22) && j >= 13 && j <= 17;
  if (bow <= 6.4 && bow >= 2.6) return bow > 5.5 || bow < 3.4 ? '#5a3210' : i + j < 17 ? '#ffe49a' : '#e0a03c';
  return shaft ? j === 10 ? '#ffe49a' : j === 13 ? '#7a4814' : '#e0a03c' : bit ? '#c4822c' : null;
}
const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.w + 6 && b.x < a.x + a.w + 6 && a.y < b.y + b.h + 6 && b.y < a.y + a.h + 6;
/** The free place nearest to where a thing belongs; its wish when there is none. */
export function freePlace(width: number, height: number, wishX: number, wishY: number, w: number, h: number, blocked: readonly Box[], edge = 24): Box {
  const fit = (x: number, y: number): Box => ({ x: Math.round(Math.max(edge, Math.min(width - w - edge, x))), y: Math.round(Math.max(edge, Math.min(height - h - edge, y))), w, h }), first = fit(wishX, wishY);
  if (!blocked.some(box => overlap(first, box))) return first;
  let best = first, least = Infinity;
  for (let y = edge; y <= height - h - edge; y += 10) for (let x = edge; x <= width - w - edge; x += 16) {
    const away = Math.hypot(x - wishX, y - wishY);
    if (away < least && !blocked.some(box => overlap({ x, y, w, h }, box))) { best = { x, y, w, h }; least = away; }
  }
  return best;
}
/** Every open door gets a sign: beside it when it can be seen, at the edge of the window with the way to it when not. */
export function placeSigns(width: number, height: number, doors: readonly DelveDoorView[], clear: DelveRoom, taken: readonly Box[], w: number, h: number): readonly (Box & { readonly door: DelveDoorView; readonly pointing: Pointing })[] {
  const blocked: Box[] = [...taken, { x: clear.mapLeft, y: 0, w: width - clear.mapLeft, h: clear.mapBottom }, { x: 0, y: 0, w: clear.ribbonRight, h: clear.ribbonBottom }];
  const me: Box = { x: width / 2 - 22, y: height / 2 - 46, w: 44, h: 66 };
  const free = (wishX: number, wishY: number): Box => freePlace(width, height, wishX, wishY, w, h, [...blocked, me]);
  // the nearest door first: its sign gets the best place
  const order = [...doors].sort((a, b) => Number(b.near) - Number(a.near) || Math.hypot(a.x - width / 2, a.y - height / 2) - Math.hypot(b.x - width / 2, b.y - height / 2));
  return order.map(door => {
    const wish = door.side === 'north' ? { x: door.x + 56, y: door.y - 36 - h / 2 } : { x: door.x - w / 2, y: door.y - 62 - h };
    const best = free(wish.x, wish.y);
    blocked.push(best);
    const cx = best.x + w / 2, cy = best.y + h / 2, dx = door.x - cx, dy = door.y - (door.side === 'north' ? 30 : 0) - cy;
    const pointing: Pointing = Math.abs(dx) * h > Math.abs(dy) * w * (dy > 0 ? .62 : 1) ? (dx < 0 ? 'west' : 'east') : dy < 0 ? 'north' : 'down';
    return { ...best, door, pointing };
  });
}
function doorSigns(c: DelveUi, doors: readonly DelveDoorView[], clear: DelveRoom, taken: readonly Box[], large: boolean, deeds: RunDeeds): void {
  if (doors.length === 0) return;
  const near = doors.find(door => door.near), button = c.touch && near ? freePlace(c.width, c.height, c.width - 190, c.height - 168, 178, 50, taken, 12) : null;
  const placed = placeSigns(c.width, c.height, doors, clear, button ? [...taken, button] : taken, large ? 214 : 166, large ? 86 : 62);
  for (const { x, y, w, door, pointing } of placed) sign(c, x, y, door.kind, pointing, { near: door.near, w, small: !large });
  if (button && near) deed(c, `door.${near.slot}`, button.x, button.y, button.w, 'Go in', () => deeds.enter(near.slot), { hot: true, h: button.h, label: `Go in: ${DOORS[near.kind].name}` });
}
