import type { Colour } from '../camp/shapes.js';
import { wrapWords } from './brush.js';
import type { DelveOwnedView } from './model.js';
import { board, deed, emblem, framed, lines, mark, onRope, plaque, rows, slab, thing, track, type EmblemSize, type Inside, type Row } from './pieces.js';
import { backdrop, inShaft, litRooms, placeForm, ROOMS } from './scene.js';
import type { DelveScreen, DelveUi } from './ui.js';

const MUTED = '#cfa988';
/** Hangs a mark of ours beside a room of the shaft. */
function roomMark(c: DelveUi, placed: ReturnType<typeof backdrop>, room: number, words: string, side: 'left' | 'right', dead = false): void {
  const [x, y] = ROOMS[onRope(room) - 1]!, reach = room % 4 === 0 ? 52 : 30, [X, Y] = inShaft(placeForm(c), placed, x + (side === 'left' ? -reach : reach + 6), y);
  mark(c, X, Y, words, { left: side === 'left', dead });
}
const things = (c: DelveUi, at: Inside, kinds: readonly string[]): void => kinds.slice(0, 3).forEach((kind, n) => thing(c, at.x + n * 50, at.y, kind));
const beside = (c: DelveUi, at: Inside, first: string, second: string, down = 8, colour: Colour = MUTED): void => { c.write(at.x + 160, at.y + down, first, { colour }); c.write(at.x + 160, at.y + down + 17, second, { colour }); };

export interface DelveEntranceModel {
  /** Deepest room so far and longest run; 0 and null for somebody who was never down. */
  readonly best: number; readonly longest: string | null; readonly wins: number;
  /** Whose tent stands over the way down. */
  readonly tentOf: string;
  /** Three things that go down with the player, and three that wait up here. */
  readonly goes: readonly string[]; readonly stays: readonly string[];
  readonly notice?: string;
}
export interface DelveGoDeeds { readonly go: () => void; readonly stay: () => void }
const STEPS = [['combat', 'Win the room', 'planter'], ['quick_hands', 'Take a boon', 'planter'], ['treasure', 'Pick a door', 'planter'], ['boss', 'Beat the guardian', 'planter']] as const;
export const goKeys = (deeds: DelveGoDeeds) => (event: { readonly key: string; readonly repeat?: boolean }): boolean => {
  if (event.key.toLowerCase() !== 'e') return false;
  if (event.repeat !== true) deeds.go();
  return true;
};
const times = (wins: number): string => wins <= 0 ? 'Never yet' : wins === 1 ? 'Once' : `${wins} times`;

/** 3. Before you go down. */
export function entranceScreen(model: DelveEntranceModel, deeds: DelveGoDeeds): DelveScreen {
  const { best } = model, known = model.wins > 0;
  const draw = (c: DelveUi): void => {
    const { width: W, height: H } = c, prize = known ? 'Yours already' : 'If you win for the first time';
    if (c.form === 'desk') {
      const ox = Math.round((W - 1280) / 2), oy = Math.round(Math.max(0, H - 720) / 2), placed = backdrop(c, 'shaft-night'), tight = H < 700, lift = tight ? -92 : 0;
      c.say(ox + 452, oy + 18, 'The Cellar Delve', { face: 'display', colour: '#ffeccb' }); c.say(ox + 452, oy + 56, `Under ${model.tentOf}’s tent. Traps, riddles, ore, and a guardian on every floor.`, { colour: '#dfe6ff' });
      if (best > 0) roomMark(c, placed, best, `Best: ${best}`, 'left');
      if (!tight) STEPS.forEach(([picture, words], n) => { const x = ox + 474 + n * 200; plaque(c, x, oy + 104, 72, 'planter', `${picture}:64`); c.say(x + 36, oy + 184, words, { align: 'center' }); if (n < 3) c.icon(x + 118, oy + 130, 'right', '#ffd98a', '#c88a4a'); });
      const top = oy + 224 + lift, low = oy + 420 + lift;
      let at = board(c, ox + 452, top, 388, 172, 'Goes down with you'); things(c, at, model.goes); lines(c, at.x, at.y + 56, at.w, 'What you wear and hold, and your combat skills. Arrows never run out.'); beside(c, at, 'Nothing wears', 'out down there.');
      at = board(c, ox + 858, top, 388, 172, 'Waits up here'); things(c, at, model.stays); lines(c, at.x, at.y + 56, at.w, 'Your bag. When it is over, won or lost, you stand here as you are now, with what you found.'); beside(c, at, 'You cannot lose', 'anything.');
      at = board(c, ox + 452, low, 500, 176, prize, 'legendary'); framed(c, at.x, at.y, 118); c.write(at.x + 134, at.y + 4, 'Delver Memorial Planter', { face: 'bold', colour: '#ffd35a' });
      lines(c, at.x + 134, at.y + 28, at.w - 134, known ? 'You know how to build it. Every further win leaves a small mark on your planter.' : 'You learn how to build it: with a sunflower, stone and fiber at a workbench. Nobody can buy it.');
      at = board(c, ox + 970, low, 276, 176, 'Your runs'); rows(c, at.x, at.y + 4, at.w, [['Deepest', best > 0 ? `Room ${best}` : 'None yet'], ['Longest', model.longest ?? 'None yet'], ['Won', times(model.wins)]]); c.write(at.x, at.y + 86, model.notice ?? 'Alone, or with your party.', { colour: model.notice ? '#ffb0a0' : MUTED });
      deed(c, 'go', ox + 970, low + 206, 276, 'Go down', deeds.go, { hot: true, h: 54, key: 'E' }); deed(c, 'stay', ox + 780, low + 210, 170, 'Not now', deeds.stay, { h: 46, key: 'Esc' });
    } else if (c.form === 'upright') {
      const placed = backdrop(c, 'shaft-night'), x = Math.round((W - 390) / 2), lack = Math.max(0, 844 - H), foot = H - 62, step = lack > 60 ? 104 : 114, top = foot - 8 - step * 3;
      c.say(W / 2, 10, 'The Cellar Delve', { face: 'display', align: 'center', colour: '#ffeccb' });
      if (best > 0 && inShaft(placeForm(c), placed, ...ROOMS[onRope(best) - 1]!)[1] < top - 20) roomMark(c, placed, best, `Best: ${best}`, 'right');
      let at = board(c, x + 8, top, 374, 100, 'Goes down with you'); things(c, at, model.goes); beside(c, at, 'What you wear, and', 'arrows without end', 5, '#f4e8d4');
      at = board(c, x + 8, top + step, 374, 100, 'Waits up here'); things(c, at, model.stays); beside(c, at, 'Your bag. You can', 'lose nothing', 5, '#f4e8d4');
      at = board(c, x + 8, top + step * 2, 374, 100, known ? prize : 'First win', 'legendary'); framed(c, at.x, at.y - 6, 58); c.write(at.x + 70, at.y + 5, known ? 'Every further win' : 'Recipe: Delver', { face: 'bold', colour: '#ffd35a' }); c.write(at.x + 70, at.y + 23, known ? 'marks your planter' : 'Memorial Planter', { face: 'bold', colour: '#ffd35a' });
      if (model.notice) c.say(W / 2, top - 22, model.notice, { align: 'center', colour: '#ffb0a0' });
      deed(c, 'stay', x + 14, foot, 130, 'Not now', deeds.stay, { h: 48 }); deed(c, 'go', x + 160, foot - 2, 216, 'Go down', deeds.go, { hot: true, h: 52 });
    } else {
      const placed = backdrop(c, 'shaft-night'), x = W - 538, low = Math.max(0, 390 - H), foot = H - 58;
      c.say(x + 12, 12 - (low >> 2), 'The Cellar Delve', { face: 'title', colour: '#ffeccb' }); c.say(W - 14, 16 - (low >> 2), best > 0 ? `Your best: room ${best}` : 'Alone, or with a party', { align: 'right', colour: '#ffd98a' });
      if (best > 0 && W >= 800) roomMark(c, placed, best, `${best}`, 'left');
      const top = 62 - low; let at = board(c, x, top, 262, 148, 'Goes down with you'); things(c, at, model.goes); lines(c, at.x, at.y + 52, at.w, 'What you wear, and arrows without end.');
      at = board(c, x + 268, top, 262, 148, 'Waits up here'); things(c, at, model.stays); lines(c, at.x, at.y + 52, at.w, 'Your bag. You can lose nothing.');
      at = board(c, x, top + 164, 530, 94, known ? prize : 'First win', 'legendary'); framed(c, at.x, at.y - 6, 50); lines(c, at.x + 62, at.y, at.w - 62, model.notice ?? (known ? 'You know how to build the Delver Memorial Planter. Every further win leaves a small mark on it.' : 'You learn to build the Delver Memorial Planter. Nobody can buy it.'));
      deed(c, 'stay', x + 106, foot, 150, 'Not now', deeds.stay, { h: 48 }); deed(c, 'go', x + 274, foot - 2, 250, 'Go down', deeds.go, { hot: true, h: 52 });
    }
  };
  return { name: 'entrance', draw, first: 'go', key: goKeys(deeds), escape: deeds.stay };
}

export interface DelveEndModel {
  readonly outcome: 'won' | 'fell'; readonly room: number; readonly roomsWon: number; readonly foes: number; readonly time: string; readonly embers: number;
  /** One sentence about what felled the player. */
  readonly by: string;
  readonly boons: readonly DelveOwnedView[]; readonly best: number; readonly previousBest: number;
  /** This win taught the planter's recipe. */
  readonly taught: boolean; readonly wins: number;
}
/** Emblems of a finished run, in rows that fit. */
function relics(c: DelveUi, x: number, y: number, w: number, h: number, boons: readonly DelveOwnedView[], sizes: readonly EmblemSize[], gap: number, dim: boolean): void {
  const s = sizes.find(size => Math.ceil(boons.length / Math.max(1, Math.floor((w + gap) / (size + gap)))) * (size + gap) - gap <= h) ?? sizes.at(-1)!, per = Math.max(1, Math.floor((w + gap) / (s + gap)));
  boons.forEach((boon, n) => emblem(c, x + n % per * (s + gap), y + Math.floor(n / per) * (s + gap), boon.picture, s, { count: boon.count, dim }));
  if (boons.length === 0) c.write(x, y + 8, 'You carried none.', { colour: MUTED });
}
export function endScreen(model: DelveEndModel, deeds: DelveGoDeeds): DelveScreen {
  return { name: `end:${model.outcome}`, draw: model.outcome === 'won' ? won(model, deeds) : fallen(model, deeds), first: model.outcome === 'won' ? 'stay' : 'go', key: goKeys(deeds), escape: deeds.stay };
}
const SAFE = 'You lost nothing you brought. You wake in the tent just as you went down, and what you found up to the last stair is in your bag.';
/** 5a. The dark had you. */
const fallen = (model: DelveEndModel, deeds: DelveGoDeeds) => (c: DelveUi): void => {
  const { width: W, height: H } = c, title = 'The dark had you', { room, best, previousBest } = model;
  const sum: readonly Row[] = [['Rooms won', String(model.roomsWon)], ['Enemies beaten', String(model.foes)], ['Time', model.time], ['Embers', model.embers > 0 ? `${model.embers}, gone cold` : 'None', '#c8b0a8']];
  const placed = backdrop(c, 'shaft-grey'); litRooms(c, placed, room > 12 ? 12 : model.roomsWon, onRope(room));
  if (c.form === 'desk') {
    const x = Math.round((W - 1280) / 2) + 560, oy = Math.round(Math.max(0, H - 720) / 2), tight = H < 700;
    c.say(x, oy + 18, title, { face: 'display', colour: '#e8dcd0' }); c.say(x, oy + 56, `Room ${room}. ${model.by}`, { colour: '#c8d4e0' }); roomMark(c, placed, room, 'You fell here', 'right');
    const top = oy + (tight ? 96 : 130); let at = board(c, x, top, 330, 190, 'This run'); rows(c, at.x, at.y + 6, at.w, sum, 30);
    at = board(c, x + 348, top, 338, 190, 'Deepest so far'); c.write(at.x + at.w / 2, at.y + 10, `Room ${best}`, { face: 'display', align: 'center', colour: '#ffd98a' });
    c.write(at.x + at.w / 2, at.y + 50, previousBest === 0 ? 'Your first time down.' : room > previousBest ? `Your old best was room ${previousBest}.` : room === best ? 'As deep as ever before.' : `This time it was room ${room}.`, { align: 'center' }); track(c, at.x + 12, at.y + 82, at.w - 24, onRope(best), { here: true });
    at = board(c, x, top + 216, 686, 132, 'The boons stay below'); relics(c, at.x + 4, at.y + 6, 450, 72, model.boons, [60, 48, 34], 14, true); lines(c, at.x + 470, at.y + 8, 166, 'They fade with the run. Next time you find others.', { colour: MUTED });
    const last = top + 374; at = board(c, x, last, 686, 88, null); lines(c, at.x, at.y + 4, at.w, SAFE);
    deed(c, 'go', x + 410, last + (tight ? 102 : 122), 276, 'Go down again', deeds.go, { hot: true, h: 54, key: 'E' }); deed(c, 'stay', x + 180, last + (tight ? 106 : 126), 210, 'To the tent', deeds.stay, { h: 46, key: 'Esc' });
  } else if (c.form === 'upright') {
    const x = Math.round((W - 390) / 2), foot = H - 62; c.say(W / 2, 10, title, { face: 'display', align: 'center', colour: '#e8dcd0' });
    const low = foot - 86, boons = low - 98, top = boons - 166;
    if (inShaft(placeForm(c), placed, ...ROOMS[onRope(room) - 1]!)[1] < top - 24) roomMark(c, placed, room, `Room ${room}`, 'right'); else c.say(W / 2, 44, `Room ${room}. ${model.by}`, { align: 'center', colour: '#c8d4e0' });
    let at = board(c, x + 8, top, 374, 150, 'This run'); rows(c, at.x, at.y + 2, at.w, sum, 26);
    at = board(c, x + 8, boons, 374, 88, 'The boons stay below'); relics(c, at.x + 2, at.y - 2, at.w - 4, 44, model.boons, [40, 34, 32], model.boons.length > 6 ? 8 : 15, true);
    at = board(c, x + 8, low, 374, 70, null); lines(c, at.x, at.y - 2, at.w, 'You lost nothing. You wake just as you went down.');
    deed(c, 'stay', x + 14, foot, 130, 'To the tent', deeds.stay, { h: 48 }); deed(c, 'go', x + 160, foot - 2, 216, 'Go down again', deeds.go, { hot: true, h: 52 });
  } else {
    const x = W - 538, low = Math.max(0, 390 - H), foot = H - 58, top = 62 - low; c.say(x + 12, 12 - (low >> 2), title, { face: 'title', colour: '#e8dcd0' }); c.say(W - 14, 16 - (low >> 2), `Room ${room}`, { align: 'right', colour: '#c8d4e0' });
    if (W >= 800) roomMark(c, placed, room, `${room}`, room % 2 === 1 ? 'left' : 'right', false);
    let at = board(c, x, top, 262, 164, 'This run'); rows(c, at.x, at.y + 4, at.w, sum, 28); at = board(c, x + 268, top, 262, 164, 'The boons stay below'); relics(c, at.x + 4, at.y + 2, at.w - 8, 110, model.boons, [48, 40, 34], 12, true);
    at = board(c, x, top + 174, 530, 78, null); lines(c, at.x, at.y, at.w, 'You lost nothing. You wake in the tent just as you went down: same Health, same hunger, same bag.');
    deed(c, 'stay', x + 94, foot, 162, 'To the tent', deeds.stay, { h: 48 }); deed(c, 'go', x + 274, foot - 2, 250, 'Go down again', deeds.go, { hot: true, h: 52 });
  }
};
const NEEDS = [['sunflower', 'Sunflower'], ['stone', 'Stone'], ['fiber', 'Fiber']] as const;
/** 5b. You came back up. */
const won = (model: DelveEndModel, deeds: DelveGoDeeds) => (c: DelveUi): void => {
  const { width: W, height: H } = c, { taught, wins } = model, prize = taught ? 'You learned to build' : 'Another win', marks = Math.min(10, Math.max(0, wins - 1));
  const sum: readonly Row[] = [['Rooms won', String(model.roomsWon)], ['Enemies beaten', String(model.foes)], ['Time', model.time], ['Embers left', String(model.embers)]];
  const tale = taught ? 'A sunflower for those who went down before you. The recipe is in your workbench now.' : `Your planter now carries ${marks === 1 ? 'one small mark' : `${marks} small marks`}, one for each win after the first.`;
  const placed = backdrop(c, 'shaft-dawn'), z = placed.zoom;
  if (c.form === 'desk') {
    const ox = Math.round((W - 1280) / 2), oy = Math.round(Math.max(0, H - 720) / 2), lift = H < 700 ? -26 : 0; c.figures.player(c, placed.x(420), placed.y(403), 4 * z);
    c.say(ox + 906, oy + 28 + (lift >> 1), 'You came back up', { face: 'display', align: 'center', colour: '#fff0cc' }); c.say(ox + 906, oy + 66 + (lift >> 1), 'Three guardians beaten, and the sun is out.', { align: 'center', colour: '#ffe6c8' });
    const y = oy + lift; let at = board(c, ox + 616, y + 118, 580, 214, prize, 'legendary'); framed(c, at.x, at.y, 154); c.write(at.x + 172, at.y + 4, 'Delver Memorial Planter', { face: 'title', colour: '#ffd35a' }); lines(c, at.x + 172, at.y + 32, at.w - 172, tale);
    if (taught) NEEDS.forEach(([kind, words], n) => { thing(c, at.x + 172 + n * 74, at.y + 92, kind); c.write(at.x + 194 + n * 74, at.y + 146, words, { face: 'small', align: 'center', colour: '#e8c9a0' }); });
    at = board(c, ox + 616, y + 360, 282, 186, 'This run'); rows(c, at.x, at.y + 4, at.w, sum, 29); at = board(c, ox + 914, y + 360, 282, 186, 'Your boons'); relics(c, at.x + 2, at.y + 2, at.w, 118, model.boons, [54, 44, 34], 6, false);
    slab(c, ox + 616, y + 560, 580, 58); track(c, ox + 640, y + 564, 532, 12); c.say(ox + 906, y + 594, taught ? 'Your first time through. Boons and embers stay below. Your finds are in your bag.' : 'Boons and embers stay below. Your finds are in your bag.', { align: 'center' });
    const foot = Math.min(y + 640, H - 60); deed(c, 'stay', ox + 920, foot, 276, 'To the tent', deeds.stay, { hot: true, h: 54, key: 'Esc' }); deed(c, 'go', ox + 690, foot + 4, 210, 'Go down again', deeds.go, { h: 46, key: 'E' });
  } else if (c.form === 'upright') {
    const x = Math.round((W - 390) / 2), foot = H - 62, tight = H < 800, boons = foot - 136, run = boons - 172, top = Math.max(76, run - 174); c.figures.player(c, placed.x(262), placed.y(243), 3 * z);
    c.say(W / 2, 14, 'You came', { face: 'display', align: 'center', colour: '#fff0cc' }); c.say(W / 2, 46, 'back up', { face: 'display', align: 'center', colour: '#fff0cc' });
    let at = board(c, x + 8, top, 374, 152, prize, 'legendary'); framed(c, at.x - 4, at.y - 2, 104); c.write(at.x + 110, at.y + 4, 'Delver Memorial', { face: 'bold', colour: '#ffd35a' }); c.write(at.x + 110, at.y + 22, 'Planter', { face: 'bold', colour: '#ffd35a' }); lines(c, at.x + 110, at.y + 46, at.w - 108, taught ? 'The recipe is in your workbench now.' : `${marks === 1 ? 'One small mark' : `${marks} small marks`} on it now.`);
    if (!tight || run > top + 160) { at = board(c, x + 8, run, 374, 150, 'This run'); rows(c, at.x, at.y + 2, at.w, sum, 26); }
    at = board(c, x + 8, boons, 374, 112, 'Your boons'); relics(c, at.x, at.y + 4, at.w, 64, model.boons, [44, 34, 32], 3, false);
    deed(c, 'go', x + 14, foot, 150, 'Again', deeds.go, { h: 48, label: 'Go down again' }); deed(c, 'stay', x + 180, foot - 2, 196, 'To the tent', deeds.stay, { hot: true, h: 52 });
  } else {
    const x = W - 524, low = Math.max(0, 390 - H), top = 46 - Math.min(24, low); if (W >= 780) c.figures.player(c, placed.x(238), placed.y(186), 3 * z); if (low < 20) c.say(x + 258, 10, 'You came back up', { face: 'title', align: 'center', colour: '#fff0cc' });
    let at = board(c, x, top, 516, 130, prize, 'legendary'); framed(c, at.x, at.y - 4, 82); c.write(at.x + 96, at.y + 4, 'Delver Memorial Planter', { face: 'bold', colour: '#ffd35a' }); lines(c, at.x + 96, at.y + 28, at.w - 96, taught ? 'With a sunflower, stone and fiber. The recipe is in your workbench now.' : tale);
    at = board(c, x, top + 140, 254, 136, null); rows(c, at.x, at.y + 2, at.w, sum, 26); at = board(c, x + 262, top + 140, 254, 136, null); relics(c, at.x + 2, at.y, at.w, 98, model.boons, [46, 40, 34], 5, false);
    const foot = H - 56; deed(c, 'go', x + 88, foot + 2, 160, 'Again', deeds.go, { h: 46, label: 'Go down again' }); deed(c, 'stay', x + 266, foot, 244, 'To the tent', deeds.stay, { hot: true, h: 50 });
  }
};

export interface DelveLeaveModel { readonly boons: number; readonly embers: number; readonly notice?: string }
/** Leaving on purpose. */
export function leaveScreen(model: DelveLeaveModel, deeds: { readonly leave: () => void; readonly stay: () => void }): DelveScreen {
  const goods = [model.boons > 0 ? `${model.boons} ${model.boons === 1 ? 'boon' : 'boons'}` : '', model.embers > 0 ? `${model.embers} ${model.embers === 1 ? 'ember' : 'embers'}` : ''].filter(Boolean).join(' and ');
  const single = model.boons + model.embers === 1, words = model.notice ?? `The run ends here${goods === '' ? '' : `: ${goods} ${single ? 'goes' : 'go'} cold`}. You wake in the tent as you were.`;
  return { name: 'leave', first: 'stay', escape: deeds.stay, draw: c => {
    const wide = c.form === 'desk', w = wide ? 440 : 366, x = Math.round((c.width - w) / 2), y = Math.round(c.height / 2) - 106;
    c.shade(0, 0, c.width, c.height, .55);
    const at = board(c, x, y, w, 212, 'Climb back up?'); plaque(c, at.x, at.y + 6, 72, 'signs', 'recovery:64'); wrapWords(words, at.w - 86).slice(0, 5).forEach((line, n) => c.write(at.x + 86, at.y + 6 + n * 18, line, { colour: model.notice ? '#ffb0a0' : '#f0e0c8' }));
    deed(c, 'stay', at.x, y + 146, wide ? 180 : 160, 'Stay below', deeds.stay, { hot: true, h: 46 }); deed(c, 'leave', at.x + at.w - (wide ? 180 : 140), y + 146, wide ? 180 : 140, 'Climb up', deeds.leave, { h: 46 });
  } };
}
