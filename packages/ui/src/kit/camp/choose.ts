import { coinPurseFromBronze } from '@orchard/sim/coin-purse';
import { fitText, measureText } from './brush.js';
import type { CampHost, CampScreen } from './host.js';
import { campShape, days, footRoom, levelLine, sideRoom, turned, type CampCharacter, type CampChooseDeeds, type CampChooseModel, type CampSheet } from './model.js';
import { BENCH, beamButton, beamHeight, bench, blocked, button, buttonWidth, dashed, dock, dot, gripLines, heading, icon, main, menu, menuHeight, meter, namePlate, nameTag, nameTagWidth, notice, noticeHeight, over, panel, plank, portrait, quiet, ring, roundButton, rule, say, slip, sprite, sunk, type MenuEntry, type Notice, type PanelInside } from './parts.js';
import type { CampPictures } from './pictures.js';
import { cog, type CampSettings } from './settings.js';
import { CAMP_PLACES, type CampScene, type CampSceneState, type CampShape } from './scene.js';
import { LOOK } from './tones.js';
import type { CampPress, CampUi } from './ui.js';

const LIST = { x: 12, y: 92, w: 268 }, SIDE = 296, PLACE = 64, SLOT_ROW = 59, FLAT = { w: 277, h: 362 };
const NOBODY = { hairKind: 'hair_1_brown', shirtKind: 'farmer_white_brown', pantsKind: 'farmer_blue', shoesKind: 'brown' };
const living = (model: CampChooseModel): number => model.characters.filter(({ daysLeft }) => daysLeft === undefined).length;
const even = (value: number): number => Math.round(value / 2) * 2;

// ---------- the camp behind it ----------
export interface Backdrop { readonly scene: CampScene; readonly pictures: CampPictures; /** Without them no screen has the button for settings. */ readonly settings?: CampSettings | undefined }
const WORDMARK = { width: 344, height: 60 };
export function wordmark(c: CampUi, pictures: CampPictures, x: number, y: number, { zoom = 1, center = false, room = c.width - 12 }: { readonly zoom?: number; readonly center?: boolean; readonly room?: number } = {}): void {
  const image = pictures.get('wordmark');
  if (!image) return;
  if (WORDMARK.width * zoom <= room) { c.picture(image, 0, 0, WORDMARK.width, WORDMARK.height, Math.round(center ? x - WORDMARK.width * zoom / 2 : x), y, zoom); return; }
  // the narrowest phones: a little smaller than painted is better than cut off
  const h = Math.round(WORDMARK.height * room / WORDMARK.width), { context } = c, smooth = context.imageSmoothingEnabled;
  context.imageSmoothingEnabled = true; context.drawImage(image, 0, 0, WORDMARK.width, WORDMARK.height, Math.round(center ? x - room / 2 : x), y + ((WORDMARK.height - h) >> 1), room, h); context.imageSmoothingEnabled = smooth;
}
/** Where the soles of the one in front stand. */
export function footOf(c: CampUi, shape: CampShape, dockTop: number, zoom: number, aside = false): { readonly x: number; readonly y: number } {
  if (shape === 'desk') return { x: c.width / 2, y: c.height - 82 * zoom };
  if (shape === 'upright') return { x: c.width / 2 + 25, y: dockTop - 12 };
  return { x: (aside ? -186 : 300) + (c.width - 844) * (c.width > 844 ? .25 : aside ? 0 : .35), y: c.height / 2 + 179 };
}
/** Whose picture lies behind the layout. A large interface on a large window has the layout of a small one, but the same
 * wide picture as on Auto. */
export function pictureShape(c: CampUi): CampShape {
  const shape = campShape(c.width, c.height), { density, auto = density } = c.view, k = density / auto;
  return shape === 'flat' && campShape(c.width * k, c.height * k) === 'desk' ? 'desk' : shape;
}
export function camp(c: CampUi, { scene }: Backdrop, state: Omit<CampSceneState, 'shape' | 'hour'> & Partial<Pick<CampSceneState, 'hour'>>, dockTop = 0, aside = false): CampShape {
  const shape = campShape(c.width, c.height);
  scene.draw(c, { hour: 'night', ...state, shape: pictureShape(c) }, { ...c.view, sole: zoom => footOf(c, shape, dockTop, zoom, aside) }, c.view.frame);
  return shape;
}
/** Smaller phones leave less room above the dock, so the one in front stands a little further off. */
export const frontSize = (room: number): number => room >= 330 ? 5 : room >= 262 ? 4 : 3;

// ---------- one character ----------
const count = (value: number): string => String(value).replace(/\B(?=(\d{3})+$)/gu, ',');
const COINS = ['gold', 'silver', 'bronze'] as const;
/** The purse in the one or two largest coins that say anything. Answers its width. */
export function purse(c: CampUi, right: number, y: number, balance: bigint): number {
  const all = coinPurseFromBronze(balance), have = COINS.filter(coin => BigInt(all[coin]) > 0n), shown = have.length === 0 ? ['bronze' as const] : have.slice(0, 2);
  let x = right;
  for (const coin of shown.toReversed()) { x -= say(c, x, y, count(Number(all[coin])), { face: 'bold', colour: '#ffe08a', align: 'right' }) + 26; sprite(c, x, y - 7, `icon_cf_coin_${coin}`, 24); x -= 6; }
  return right - x - 6;
}
/** The same purse in words: "12 gold, 4 silver". */
export function purseWords(balance: bigint): string {
  const all = coinPurseFromBronze(balance), have = COINS.filter(coin => BigInt(all[coin]) > 0n).slice(0, 2);
  return have.length === 0 ? '0 bronze' : have.map(coin => `${count(Number(all[coin]))} ${coin}`).join(', ');
}
/** The three meters in one line. 22 high. */
function vitals(c: CampUi, x: number, y: number, w: number, sheet: CampSheet): void {
  const a = Math.floor((w - 20) / 3);
  (['health', 'vigour', 'hunger'] as const).forEach((kind, n) => { meter(c, x + n * (a + 10), y, a, kind, sheet[kind], true); });
}
function whereabouts(c: CampUi, x: number, y: number, w: number, { where, seen }: CampCharacter): number {
  const t = measureText(seen);
  say(c, x + w, y + 5, seen, { colour: LOOK.muted, align: 'right' }); icon(c, x + w - t - 24, y, 'clock', LOOK.muted);
  if (where) { icon(c, x - 3, y, 'pin', '#ff9a76'); say(c, x + 20, y + 5, fitText(where, w - t - 52)); }
  return 24;
}
/** A long name takes small letters rather than run into its number. */
export const skillFace = (name: string, level: number, width: number): 'text' | 'small' =>
  36 + measureText(name) + 6 + measureText(String(level), 'bold') + 7 > width ? 'small' : 'text';
function skills(c: CampUi, x: number, y: number, w: number, list: CampSheet['skills']): number {
  const a = Math.floor((w - 8) / 2);
  list.forEach(({ name, level, picture }, k) => {
    const X = x + k % 2 * (a + 8), Y = y + Math.floor(k / 2) * 37;
    sunk(c, X, Y, a, 34); sprite(c, X + 2, Y + 1, picture); say(c, X + 36, Y + 12, name, { face: skillFace(name, level, a) }); say(c, X + a - 7, Y + 12, String(level), { face: 'bold', colour: LOOK.gold, align: 'right' });
  });
  return Math.ceil(list.length / 2) * 37 - 3;
}
function slots(c: CampUi, id: string, x: number, y: number, w: number, list: readonly { readonly stack: CampSheet['held'][number]; readonly placeholder?: CampSheet['worn'][number]['slot']; readonly label: string }[]): number {
  const per = w >= 330 ? 6 : 5, step = Math.min(60, (w - 52) / (per - 1));
  list.forEach(({ stack, placeholder, label }, k) => c.hands.slot({ id: `${id}-${k}`, x: even(x - 2 + k % per * step), y: even(y - 2 + Math.floor(k / per) * SLOT_ROW), stack, label, ...(placeholder && { placeholder }) }));
  return Math.ceil(list.length / per) * SLOT_ROW;
}
const heldOf = (sheet: CampSheet, w: number) => Array.from({ length: w >= 330 ? 6 : 5 }, (_, n) => ({ stack: sheet.held[n] ?? null, label: `Held ${n + 1}` }));
const wornOf = (sheet: CampSheet) => sheet.worn.map(({ slot, label, stack }) => ({ stack, placeholder: slot, label }));
/** short leaves out what the dock of a phone shows already; wide lays it in two columns; brief stops after the skills. */
interface SheetOptions { readonly notice?: Notice; readonly short?: boolean; readonly wide?: boolean; readonly brief?: boolean }
export function sheetHeight(w: number, character: CampCharacter, { notice: strip, short, brief }: SheetOptions = {}): number {
  const top = (strip ? noticeHeight(w, strip) + 10 : 0) + (short ? 0 : 56), { sheet } = character;
  if (!sheet) return top + 44;
  const own = 90 + 5 + 23 + Math.ceil(sheet.skills.length / 2) * 37 - 3 + 7, per = w >= 330 ? 6 : 5;
  return top + own + (brief ? 0 : 22 + SLOT_ROW + 3 + 22 + Math.ceil(sheet.worn.length / per) * SLOT_ROW);
}
function sheetOf(c: CampUi, x: number, y: number, w: number, character: CampCharacter, { notice: strip, short, wide, brief }: SheetOptions = {}): void {
  const { sheet } = character;
  let q = y, X = x, W = wide ? w - 280 : w;
  if (strip) q += notice(c, x, q, w, strip) + 10;
  if (!short) { say(c, x, q + 3, levelLine(character), { face: 'bold', colour: LOOK.gold }); if (sheet) purse(c, x + W, q + 3, sheet.purse); q += 24; q += whereabouts(c, x, q, W, character) + 8; }
  if (!sheet) { say(c, x, q + 4, 'Has not been in the world yet.', { colour: LOOK.muted }); return; }
  for (const kind of ['health', 'vigour', 'hunger'] as const) q += meter(c, x, q, W, kind, sheet[kind]);
  q += 5; q += heading(c, x, q, W, 'Skills') + 1; q += skills(c, x, q, W, sheet.skills) + 7;
  if (brief) return;
  if (wide) { X = x + W + 16; W = 264; q = y; }
  if (short) { const p = purse(c, X + W, q + 3, sheet.purse); q += heading(c, X, q, W - p - 6, 'Held'); } else q += heading(c, X, q, W, 'Held');
  q += slots(c, 'held', X, q, W, heldOf(sheet, W)) + 3; q += heading(c, X, q, W, 'Worn'); slots(c, 'worn', X, q, W, wornOf(sheet));
}

// ---------- what is going on ----------
const noticeFor = (model: CampChooseModel, character: CampCharacter | undefined, short = false): Notice | undefined =>
  model.away ? { says: 'refused', title: 'The server is away', text: 'Your farm is safe. We keep asking.' }
    : model.problem ? { says: 'refused', title: 'That did not work', text: model.problem }
      : character?.daysLeft !== undefined ? { says: 'waiting', title: `Leaves in ${days(character.daysLeft)}`, text: short ? 'Bag, clothes, skills and purse are kept.' : 'Until then bag, clothes, skills and purse are kept.' }
        : character?.away ? { says: 'waiting', title: short ? 'Playing on another device' : 'On another device', text: short ? 'Play here and it stops there.' : 'Play here and it stops there. Nothing is lost.' } : undefined;
const enterLabel = (character: CampCharacter, w: number): string => {
  if (character.daysLeft === undefined) return character.away ? 'Play here instead' : 'Enter world';
  const label = `Bring ${character.name} back`;
  return measureText(label, 'title') <= w - 56 ? label : 'Bring back';
};
/** The one green button: enter, bring back, or make somebody. */
function goOn(c: CampUi, model: CampChooseModel, deeds: CampChooseDeeds, box: Pick<CampPress, 'x' | 'y' | 'w' | 'h'>): void {
  const character = model.characters[model.selected], leaving = character?.daysLeft !== undefined, label = character ? enterLabel(character, box.w) : 'Make your first character';
  const name = !character ? 'plus' as const : leaving ? 'turn' as const : 'play' as const, id = 'go';
  if (model.busy) blocked(c, { id, label: model.busy, ...box }, 'One moment', 'hourglass');
  else if (model.away) blocked(c, { id, label, ...box }, 'Waiting for the server', name);
  else if (leaving && living(model) >= model.limit) blocked(c, { id, label, ...box }, `All ${number(model.limit)} places are in use`, name);
  else main(c, { id, label, ...box, run: () => { if (!character) deeds.make(); else if (leaving) deeds.restore(); else deeds.enter(); } }, { icon: name });
}
const NUMBERS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
const number = (value: number): string => NUMBERS[value] ?? String(value);
function menuFor(model: CampChooseModel, deeds: CampChooseDeeds, shape: CampShape): readonly (MenuEntry | null)[] {
  const character = model.characters[model.selected], off = model.away || model.busy !== undefined, leaving = character?.daysLeft !== undefined, small = shape !== 'desk', full = living(model) >= model.limit;
  return [
    ...(character && !leaving ? [...(small ? [{ id: 'menu-looks', label: 'Change looks', icon: 'shirt' as const, off, run: deeds.looks }] : []), { id: 'menu-rename', label: 'Rename', icon: 'pencil' as const, off, run: deeds.rename }] : []),
    ...(small && character ? [{ id: 'menu-new', label: full ? 'All places in use' : 'New character', icon: 'plus' as const, off: off || full, run: deeds.make }] : []),
    ...(small && model.settings ? [{ id: 'menu-settings', label: 'Settings', icon: 'gear' as const, run: deeds.settings }] : []),
    ...(small ? [{ id: 'menu-out', label: 'Sign out', icon: 'door' as const, run: deeds.signOut }] : []),
    ...(character && !leaving ? [null, { id: 'menu-delete', label: 'Delete', icon: 'bin' as const, bad: true, off: off || character.away === true, run: deeds.remove }] : []),
  ];
}

// ---------- the list and the heads ----------
/** As many rows as fit, always with the chosen one among them. */
export function windowOf(total: number, room: number, chosen: number): readonly [number, number] {
  if (total <= room) return [0, total];
  const from = Math.max(0, Math.min(total - room, chosen - (room >> 1)));
  return [from, from + room];
}
function place(c: CampUi, x: number, y: number, w: number, h: number, character: CampCharacter, on: boolean, index: number, deeds: CampChooseDeeds, still: boolean): void {
  const leaving = character.daysLeft !== undefined, id = `place-${character.number}`, s = h - 14, a = x + s + 17, r = x + w - 12, low = h < 60;
  const look = c.press({ id, label: `${character.name}, ${leaving ? `leaves in ${days(character.daysLeft!)}` : levelLine(character)}${character.away ? ', playing elsewhere' : ''}`, x: even(x), y: even(y), w: even(w), h: even(h), run: () => deeds.select(index) });
  if (leaving) { sunk(c, x, y, w, h, '#1b1826', '#33303f', '#4a4658'); if (on || look.focused || look.hovered) ring(c, x, y, w, h, look.focused); } else slip(c, x, y, w, h, on, look);
  const ink = on && !leaving ? '#3f2832' : undefined, sub = on ? '#7a4632' : '#e6c6a0';
  portrait(c, x + 7, y + 6, s, character.looks, { on: on && !leaving, dim: leaving });
  if (leaving) {
    const bw = 112;
    say(c, a, y + 9, fitText(character.name, w - s - 34 - (low ? bw : 0), 'bold'), { face: 'bold', colour: LOOK.muted });
    if (!low) say(c, a, y + 29, 'Leaves in', { colour: LOOK.muted, face: 'small' });
    say(c, a, y + (low ? 28 : 44), days(character.daysLeft!), { colour: LOOK.warn });
    button(c, { id: `back-${character.number}`, label: 'Bring back', x: even(x + w - bw - 6), y: even(y + h - 38), w: bw, h: 32, disabled: still, run: () => { deeds.select(index); deeds.restore(); } });
    return;
  }
  const level = say(c, r, y + 9, `Level ${character.level}`, { colour: ink ?? LOOK.beam, align: 'right' });
  say(c, a, y + 9, fitText(character.name, r - level - a - 6, 'bold'), { face: 'bold', colour: ink ?? '#ffeccb' });
  if (character.away) { if (!low) say(c, a, y + 28, character.title, { colour: sub }); const Y = y + (low ? 28 : 46); dot(c, a, Y + 1, 4.5, on ? '#1f7a45' : '#8fe06a'); say(c, a + 14, Y, 'Playing elsewhere', { colour: on ? '#22593e' : '#b9f07a' }); return; }
  say(c, a, y + 28, character.title, { colour: sub });
  if (!low) say(c, a, y + 47, character.where || character.seen, { colour: sub, face: 'small' });
}
function emptyPlace(c: CampUi, x: number, y: number, w: number, n: number, deeds: CampChooseDeeds, still: boolean): void {
  const look = c.press({ id: `empty-${n}`, label: 'Empty place. New character', x: even(x), y: even(y), w: even(w), h: 40, disabled: still, run: deeds.make }), lit = look.hovered || look.focused;
  dashed(c, x, y, w, 40, lit); icon(c, x + 22, y + 10, 'plus', lit ? LOOK.gold : '#8f88a6'); say(c, x + 67, y + 15, lit ? 'New character' : 'Empty place', { colour: lit ? LOOK.gold : '#b8b1c8' });
}
function list(c: CampUi, model: CampChooseModel, deeds: CampChooseDeeds, still: boolean): void {
  const { characters, selected, limit, farm } = model, free = Math.max(0, limit - living(model)), room = c.height - BENCH - 6 - LIST.y - beamHeight(c) - 14 - (farm ? 54 : 4);
  // on a low window the rows are lower, and with many deleted characters the list shows a part of itself
  let h = PLACE, rows = characters.length;
  if (rows * (h + 6) + free * 46 > room) h = 50;
  if (rows * (h + 6) + free * 46 > room) rows = Math.max(1, Math.floor((room - free * 46 - 22) / (h + 6)));
  const [from, to] = windowOf(characters.length, rows, selected), cut = rows < characters.length;
  const height = beamHeight(c) + 14 + rows * (h + 6) + (cut ? 22 : 0) + free * 46 + (farm ? 54 : 4), f = panel(c, LIST.x, LIST.y, LIST.w, height, { title: 'Your characters', right: `${living(model)} of ${limit}` }), X = f.x - 5, W = f.w + 10;
  let y = f.y - 2;
  for (let n = from; n < to; n += 1) { place(c, X, y, W, h, characters[n]!, n === selected, n, deeds, still); y += h + 6; }
  if (cut) { say(c, X + W / 2, y + 2, `${from + 1} to ${to} of ${characters.length}`, { colour: LOOK.muted, align: 'center' }); y += 22; }
  for (let n = 0; n < free; n += 1) { emptyPlace(c, X, y, W, n, deeds, still); y += 46; }
  if (farm) { rule(c, X, y + 4, W); icon(c, X + 2, y + 22, 'barn', '#ff9a76'); say(c, X + 30, y + 16, fitText(farm, W - 34, 'bold'), { face: 'bold' }); say(c, X + 30, y + 34, 'Shared by all of them', { colour: LOOK.muted }); }
}
/** Round heads for a phone; free places with a plus. */
function heads(c: CampUi, x: number, y: number, w: number, model: CampChooseModel, deeds: CampChooseDeeds, { s = 52, per = 6, rows = 1, still = false }: { readonly s?: number; readonly per?: number; readonly rows?: number; readonly still?: boolean } = {}): void {
  const { characters, selected, limit } = model, free = Math.max(0, limit - living(model)), room = per * rows, shown = Math.min(characters.length, Math.max(1, room - Math.min(free, characters.length >= room ? 1 : free)));
  const [from, to] = windowOf(characters.length, shown, selected), gap = (w - per * s) / (per - 1), at = (k: number) => [even(x + k % per * (s + gap)), y + Math.floor(k / per) * (s + 8)] as const;
  let k = 0;
  for (let n = from; n < to; n += 1, k += 1) {
    const character = characters[n]!, [X, Y] = at(k), look = c.press({ id: `place-${character.number}`, label: `${character.name}, ${character.daysLeft === undefined ? levelLine(character) : `leaves in ${days(character.daysLeft)}`}`, x: X, y: even(Y), w: s, h: s, run: () => deeds.select(n) });
    portrait(c, X, Y, s, character.looks, { round: true, on: n === selected, dim: character.daysLeft !== undefined, top: 13 - (s - 52) / 4 });
    if (look.focused) ring(c, X, Y, s, s, true, { r: s / 2 + 3 });
    if (character.away) { dot(c, X + s - 14, Y + s - 14, 7, LOOK.rim); dot(c, X + s - 12, Y + s - 12, 5, '#7ed957'); }
  }
  for (let n = 0; n < free && k < room; n += 1, k += 1) {
    const [X, Y] = at(k), look = c.press({ id: `empty-${n}`, label: 'Empty place. New character', x: X, y: even(Y), w: s, h: s, disabled: still, run: deeds.make }), lit = look.hovered || look.focused;
    dashed(c, X, Y, s, s, lit, true); icon(c, X + (s >> 1) - 10, Y + (s >> 1) - 10, 'plus', lit ? LOOK.gold : LOOK.muted);
  }
}
/** The heads and plates over the people in the camp, who can be pressed as well. */
function people(c: CampUi, { scene }: Backdrop, model: CampChooseModel, deeds: CampChooseDeeds, left: number, right: number, plates: boolean, still: boolean): void {
  const who = present(model);
  for (const spot of scene.spots) {
    const index = spot.person === null ? undefined : who[spot.person], character = index === undefined ? undefined : model.characters[index];
    if (index === undefined || !character) continue;
    const front = index === model.selected, w = Math.min(front ? 150 : 96, 2 * Math.min(spot.x - left, right - spot.x)), h = spot.y - spot.top;
    if (w > 20 && h > 20) c.press(front ? { id: 'figure', label: `${character.name}. Drag to turn`, x: even(spot.x - w / 2), y: even(spot.top), w: even(w), h: even(h), drag: deeds.turn, pointerOnly: true }
      : { id: `person-${character.number}`, label: character.name, x: even(spot.x - w / 2), y: even(spot.top), w: even(w), h: even(h), pointerOnly: true, disabled: still, run: () => deeds.select(index) });
    if (!plates || front) continue;
    const facts = `level ${character.level}`, half = nameTagWidth(character.name, facts) / 2, side = spot.y > c.height * .61, x = Math.max(left + half + 2, Math.min(right - half - 2, spot.x));
    nameTag(c, x, side ? spot.y + 34 : spot.top - 6, character.name, facts);
  }
}
/** Who stands in the camp, as indices into the characters: everybody who stays, and a deleted one only while it is chosen. */
const present = ({ characters, selected }: CampChooseModel): readonly number[] => {
  const all = characters.flatMap(({ daysLeft }, n) => daysLeft === undefined || n === selected ? [n] : []);
  return all.length <= CAMP_PLACES ? all : [...all.filter(n => n !== selected).slice(0, CAMP_PLACES - 1), selected].toSorted((a, b) => a - b);
};
const sceneOf = (model: CampChooseModel, r?: number): Omit<CampSceneState, 'shape' | 'hour'> => ({
  people: present(model).map(n => ({ looks: model.characters[n]!.looks, leaving: model.characters[n]!.daysLeft !== undefined })),
  selected: Math.max(0, present(model).indexOf(model.selected)), facing: model.facing, invite: model.characters.length > 0, ...(model.characters.length === 0 && { nobodyYet: true }), ...(r !== undefined && r !== 5 && { front: { dx: 0, dy: 0, r } }),
});

// ---------- a wide window ----------
function hello(c: CampUi, back: Backdrop, deeds: CampChooseDeeds, m: number, foot: number, still: boolean): void {
  const spot = back.scene.spots[0], y = spot ? spot.y : foot;
  roundButton(c, { id: 'hello', label: 'Make your first character', x: even(m - 22), y: even(y - 92), d: 44, disabled: still, run: deeds.make }, 'plus', 'green');
  namePlate(c, m, Math.min(y + 20, foot), 'A free place by the fire', 'Who will live on the farm?');
}
function desk(c: CampUi, back: Backdrop, model: CampChooseModel, deeds: CampChooseDeeds): void {
  const m = even(c.width / 2), character = model.characters[model.selected], still = model.away === true || model.busy !== undefined;
  camp(c, back, sceneOf(model));
  const right = c.width - 16, h = 44, benchTop = c.height - BENCH;
  if (character) {
    people(c, back, model, deeds, LIST.x + LIST.w, c.width - SIDE - 12, true, still);
    wordmark(c, back.pictures, 14, 4); over(c, 22, 69, 'Choose your character', { face: 'title', colour: LOOK.title });
    const foot = back.scene.spots[0]?.y ?? benchTop - 76, plateY = Math.min(foot + 21, benchTop - 55);
    const plate = namePlate(c, m, plateY, character.name, character.daysLeft !== undefined ? `Leaves in ${days(character.daysLeft)}` : levelLine(character));
    if (model.characters.length > 1) for (const [id, x, name, step] of [['previous', plate.x - 56, 'chevronLeft', -1], ['next', plate.x + plate.w + 12, 'chevronRight', 1]] as const) {
      roundButton(c, { id, label: step < 0 ? 'Previous character' : 'Next character', x: even(x), y: even(plateY + 2), d: 44, disabled: still, run: () => deeds.select(model.selected + step) }, name);
    }
    list(c, model, deeds, still); side(c, model, deeds, character);
    const box = sideBox(c, model, character); cog(c, back, box.y >= 62 ? right - 44 : box.x - 52, 14);
  } else { wordmark(c, back.pictures, m, 14, { zoom: 2, center: true }); hello(c, back, deeds, m, benchTop - 55, still); cog(c, back, right - 44, 14); }
  const b = bench(c), y = even(b.mid - 21), full = living(model) >= model.limit, w = character ? 264 : 340;
  if (character) {
    if (full) blocked(c, { id: 'new', label: 'New character', x: 16, y, w: 196, h }, `All ${number(model.limit)} places are in use`, 'plus'); else button(c, { id: 'new', label: 'New character', x: 16, y, w: 170, h, disabled: still, run: deeds.make }, { icon: 'plus' });
    if (character.daysLeft === undefined) button(c, { id: 'looks', label: 'Change looks', x: full ? 220 : 194, y, w: 160, h, disabled: still, run: deeds.looks }, { icon: 'shirt' });
  }
  goOn(c, model, deeds, { x: m - (w >> 1), y: even(b.mid - 26), w, h: 52 });
  button(c, { id: 'out', label: 'Sign out', x: even(right - 116), y, w: 116, h, run: deeds.signOut }, { icon: 'door' });
  if (model.settings) button(c, { id: 'settings', label: 'Settings', x: right - 240, y, w: 116, h, run: deeds.settings }, { icon: 'gear' });
}
/** The panel of the chosen one: as high as it needs, and without the worn things where a window is too low. */
function sideBox(c: CampUi, model: CampChooseModel, character: CampCharacter): { readonly x: number; readonly y: number; readonly h: number; readonly options: SheetOptions } {
  const strip = noticeFor(model, character), w = SIDE - 30, room = c.height - BENCH - 10, tall = (options: SheetOptions) => beamHeight(c) + 18 + sheetHeight(w, character, options);
  let options: SheetOptions = { ...(strip && { notice: strip }) };
  if (tall(options) > room - 12) options = { ...options, brief: true };
  const h = tall(options);
  return { x: even(c.width - SIDE - 12), y: even(Math.max(12, Math.min(LIST.y, room - h))), h, options };
}
function side(c: CampUi, model: CampChooseModel, deeds: CampChooseDeeds, character: CampCharacter): void {
  const { x, y, h, options } = sideBox(c, model, character), open = model.open === 'menu', off = model.busy !== undefined || character.daysLeft !== undefined;
  const f = panel(c, x, y, SIDE, h, { title: character.name, ...(!off && { beam: (right: number, top: number) => beamButton(c, right, top, { id: 'more', label: 'More', run: () => deeds.open(open ? undefined : 'menu') }, 'More', 'more', { open }) }) });
  sheetOf(c, f.x, f.y - 2, f.w, character, options);
}

// ---------- a phone held upright: camp above, everything to press within reach of the thumb ----------
interface UprightPlan { readonly x: number; readonly w: number; readonly main: number; readonly dock: number }
function uprightPlan(c: CampUi, notice: Notice | undefined, sheet: boolean): UprightPlan {
  const w = Math.min(c.width - 32, 440), x = even((c.width - w) / 2), enter = even(c.height - footRoom(c) - 56);
  return { x, w: even(w), main: enter, dock: even(enter - 74 - (notice ? noticeHeight(w, notice) + 78 : sheet ? 124 : 96)) };
}
/** Where the dock of an upright phone begins when nothing special is said. */
export const restingDock = (c: CampUi): number => uprightPlan(c, undefined, false).dock;
const topRoom = (c: CampUi): number => c.height >= 760 ? 52 : 14;
function who(c: CampUi, x: number, y: number, w: number, character: CampCharacter, deeds: CampChooseDeeds, open: boolean): void {
  const name = fitText(character.name, 150, 'title'), q = say(c, x, y, name, { face: 'title' }) + 12;
  say(c, x + q, y + 3, fitText(levelLine(character), w - q - 56, 'bold'), { face: 'bold', colour: LOOK.gold });
  let a = x;
  if (character.where) { icon(c, x - 3, y + 21, 'pin', '#ff9a76'); a = x + 20 + say(c, x + 20, y + 26, character.where) + 14; }
  say(c, a, y + 26, fitText(character.seen, x + w - 56 - a), { colour: LOOK.muted });
  quiet(c, { id: 'more', label: 'More', x: even(x + w - 44), y: even(y - 4), w: 44, h: 44, run: () => deeds.open(open ? undefined : 'menu') }, { icon: 'more', see: .5, ...(open && { line: LOOK.gold }) });
}
function upright(c: CampUi, back: Backdrop, model: CampChooseModel, deeds: CampChooseDeeds): void {
  const character = model.characters[model.selected], still = model.away === true || model.busy !== undefined, top = topRoom(c), mid = c.width / 2;
  if (!character) {
    const enter = even(c.height - footRoom(c) - 56), dockTop = enter - 46;
    camp(c, back, sceneOf(model, 5), Math.min(dockTop - 90, 536)); wordmark(c, back.pictures, mid, top, { center: true });
    quiet(c, { id: 'more', label: 'More', x: even(c.width - 60), y: even(top + 66), w: 44, h: 44, run: () => deeds.open('menu') }, { icon: 'more', see: .7 });
    cog(c, back, c.width - 112, top + 66); hello(c, back, deeds, even(mid + 25), dockTop - 60, still); dock(c, dockTop); goOn(c, model, deeds, { x: 16, y: enter, w: c.width - 32 - c.width % 2, h: 56 });
    return;
  }
  const strip = noticeFor(model, character, true), plan = uprightPlan(c, strip, character.sheet !== undefined);
  if (model.open === 'sheet') {
    const room = plan.main - top - 40, high = (brief: boolean) => 78 + sheetHeight(plan.w, character, { short: true, brief }) + 14, brief = high(false) > room, y = even(plan.main - Math.min(room, high(brief)));
    camp(c, back, sceneOf(model, 5), y); cog(c, back, c.width - 60, Math.min(top + 66, y - 48));
    dock(c, y, { see: .95, handle: { id: 'handle', label: 'Close', run: () => deeds.open(undefined) } });
    who(c, plan.x, y + 24, plan.w, character, deeds, false); rule(c, plan.x, y + 70, plan.w); sheetOf(c, plan.x, y + 78, plan.w, character, { short: true, brief });
    goOn(c, model, deeds, { x: plan.x, y: plan.main, w: plan.w, h: 56 });
    return;
  }
  camp(c, back, sceneOf(model, frontSize(plan.dock - top - 40)), plan.dock); people(c, back, model, deeds, 0, c.width, false, still);
  wordmark(c, back.pictures, mid, top, { center: true }); cog(c, back, c.width - 60, top + 66);
  if (model.farm && c.height >= 700) over(c, mid, top + 58, `${model.farm}, shared by all of them`, { face: 'small', align: 'center' });
  dock(c, plan.dock, { handle: { id: 'handle', label: 'More about this character', run: () => deeds.open('sheet') } });
  who(c, plan.x, plan.dock + 26, plan.w, character, deeds, model.open === 'menu');
  if (strip) notice(c, plan.x, plan.dock + 70, plan.w, strip); else if (character.sheet) vitals(c, plan.x, plan.dock + 80, plan.w, character.sheet);
  heads(c, plan.x, plan.main - 74, plan.w, model, deeds, { still, s: Math.min(52, Math.floor((plan.w - 20) / 12) * 2) });
  goOn(c, model, deeds, { x: plan.x, y: plan.main, w: plan.w, h: 56 });
}

// ---------- a phone lying down: camp on the left, one slim panel on the right ----------
function flatBox(c: CampUi): { readonly x: number; readonly y: number; readonly h: number } {
  const h = Math.min(FLAT.h, c.height - 20);
  return { x: even(c.width - sideRoom(c) - FLAT.w), y: even((c.height - h) / 2), h };
}
const moreOn = (c: CampUi, deeds: CampChooseDeeds, open: boolean) => (right: number, top: number): number => beamButton(c, right, top, { id: 'more', label: 'More', run: () => deeds.open(open ? undefined : 'menu') }, 'More', 'more', { open });
function gripOn(c: CampUi, x: number, y: number, press: Pick<CampPress, 'label' | 'run'>): void {
  const look = c.press({ id: 'handle', x: even(x - 24), y: even(y), w: 44, h: 64, ...press });
  plank(c, x - 12, y, 20, 64, { nails: false, corner: { cut: 5 }, seed: 8 }); if (look.focused || look.hovered) ring(c, x - 12, y, 20, 64, look.focused); gripLines(c, x - 5, y + 19, true);
}
function flat(c: CampUi, back: Backdrop, model: CampChooseModel, deeds: CampChooseDeeds): void {
  const character = model.characters[model.selected], still = model.away === true || model.busy !== undefined, strip = noticeFor(model, character, true);
  if (character && model.open === 'sheet') {
    camp(c, back, sceneOf(model), 0, true);
    const w = 571, h = Math.min(FLAT.h, c.height - 20), x = even(c.width - sideRoom(c) - w), y = even((c.height - h) / 2), f = panel(c, x, y, w, h, { title: character.name, beam: moreOn(c, deeds, false) });
    if (y >= 62) cog(c, back, c.width - sideRoom(c) - 44, 14); else if (x >= 62) cog(c, back, x - 58, 62);
    gripOn(c, x, even(y + h / 2 - 34), { label: 'Close', run: () => deeds.open(undefined) }); sheetOf(c, f.x, f.y - 4, f.w, character, { wide: true });
    if (h >= 356) goOn(c, model, deeds, { x: even(x + w - 279), y: even(y + h - 62), w: 264, h: 52 });
    return;
  }
  const box = flatBox(c);
  camp(c, back, sceneOf(model)); wordmark(c, back.pictures, Math.max(8, Math.min(even(box.x / 2 - 172 + 52), box.x - 352)), 8, { room: box.x - 16 });
  if (!character) {
    const w = 300, x = even(c.width - sideRoom(c) - w), y = even(c.height / 2 - 40);
    quiet(c, { id: 'more', label: 'More', x: even(c.width - sideRoom(c) - 44), y: 14, w: 44, h: 44, run: () => deeds.open('menu') }, { icon: 'more', see: .7 });
    cog(c, back, c.width - sideRoom(c) - 96, 14);
    namePlate(c, x + w / 2, y - 60, 'A free place by the fire', 'Who will live on the farm?'); goOn(c, model, deeds, { x, y, w, h: 56 });
    return;
  }
  people(c, back, model, deeds, 0, box.x - 14, false, still);
  if (model.farm && c.height > 370) over(c, even(Math.min(box.x / 2 + 52, box.x - 16 - measureText(`${model.farm}, shared by all of them`, 'small') / 2)), 64, `${model.farm}, shared by all of them`, { face: 'small', align: 'center' });
  if (box.y >= 62) cog(c, back, c.width - sideRoom(c) - 44, 14); else cog(c, back, box.x - 58, model.farm && c.height > 370 ? 84 : 62);
  const f = panel(c, box.x, box.y, FLAT.w, box.h, { title: character.name, beam: moreOn(c, deeds, model.open === 'menu') }), enter = even(box.y + box.h - 66);
  gripOn(c, box.x, even(box.y + 146), { label: 'More about this character', run: () => deeds.open('sheet') });
  flatInside(c, f, enter, model, deeds, character, strip, still);
  goOn(c, model, deeds, { x: f.x + f.x % 2, y: enter, w: f.w - f.w % 2, h: 54 });
}
function flatInside(c: CampUi, f: PanelInside, enter: number, model: CampChooseModel, deeds: CampChooseDeeds, character: CampCharacter, strip: Notice | undefined, still: boolean): void {
  // from the bottom: the heads, then as many facts as there is room for
  const two = enter - f.y >= 112 + 24 + (strip ? noticeHeight(f.w, strip) + 8 : 0), headsAt = enter - (two ? 122 : 52);
  let y = f.y;
  const fits = (h: number) => y + h <= headsAt;
  if (strip) { if (two || !model.problem) { say(c, f.x, y + 2, levelLine(character), { face: 'bold', colour: LOOK.gold }); y += 20; } if (fits(noticeHeight(f.w, strip))) y += notice(c, f.x, y, f.w, strip) + 8; }
  else {
    say(c, f.x, y + 2, levelLine(character), { face: 'bold', colour: LOOK.gold }); y += 22;
    if (fits(32)) { whereabouts(c, f.x, y, f.w, character); y += 34; }
    if (character.sheet && fits(26)) vitals(c, f.x, y, f.w, character.sheet);
  }
  if (two) heads(c, f.x + 18, headsAt, f.w - 36, model, deeds, { per: 3, rows: 2, still }); else heads(c, f.x, headsAt, f.w, model, deeds, { s: 40, still });
}

// ---------- the opened menu ----------
function opened(c: CampUi, model: CampChooseModel, deeds: CampChooseDeeds): void {
  const shape = campShape(c.width, c.height), character = model.characters[model.selected], entries = menuFor(model, deeds, shape), h = menuHeight(c, entries), title = character?.name ?? 'More', close = () => deeds.open(undefined);
  c.press({ id: 'menu-close', label: 'Close', x: 0, y: 0, w: c.width - c.width % 2, h: c.height - c.height % 2, pointerOnly: true, run: close });
  if (shape === 'desk') { const { x, y } = sideBox(c, model, character!); menu(c, x + SIDE - 196, y + 38, 188, title, entries); return; }
  c.veil(0, 0, c.width, c.height, LOOK.veil, .45);
  if (shape === 'flat') { const box = flatBox(c); menu(c, even(c.width - sideRoom(c) - 244), even(Math.max(6, Math.min(box.y + 50, c.height - h - 6))), 228, title, entries); return; }
  if (!character) { menu(c, even(c.width - 244), topRoom(c) + 112, 228, title, entries); return; }
  const plan = uprightPlan(c, noticeFor(model, character, true), character.sheet !== undefined);
  menu(c, even(plan.x + plan.w - 224), Math.max(6, plan.dock + 16 - h), 228, title, entries);
  quiet(c, { id: 'more-close', label: 'Close', x: even(plan.x + plan.w - 44), y: even(plan.dock + 22), w: 44, h: 44, pointerOnly: true, run: close }, { icon: 'more', see: .95, line: LOOK.gold });
}

/** Choose your character: who stands round the fire, everything about the one in front, and the way into the world. */
export function chooseScreen(back: Backdrop, model: CampChooseModel, deeds: CampChooseDeeds): CampScreen {
  const base = (c: CampUi): void => {
    const shape = campShape(c.width, c.height);
    (shape === 'desk' ? desk : shape === 'upright' ? upright : flat)(c, back, model, deeds);
    if (model.busy) c.veil(0, 0, c.width, c.height, LOOK.veil, .2);
  };
  const { characters, selected } = model, character = characters[selected], still = model.away === true || model.busy !== undefined;
  return {
    name: 'choose', first: 'go', layers: model.open === 'menu' ? [base, c => opened(c, model, deeds)] : [base],
    escape: () => { if (!model.open) return false; deeds.open(undefined); return true; },
    key: key => {
      if (model.open === 'menu' || still) return false;
      if (key === 'ArrowLeft' || key === 'ArrowRight') { if (characters.length > 1) deeds.select(selected + (key === 'ArrowLeft' ? -1 : 1)); return true; }
      if (key !== 'Enter') return false;
      if (!character) deeds.make(); else if (character.daysLeft === undefined) deeds.enter(); else if (living(model) < model.limit) deeds.restore();
      return true;
    },
  };
}
export { NOBODY, buttonWidth, turned };
export type { CampHost };
