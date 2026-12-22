import { BRASS } from './brush.js';
import { card, CARD_SIZE, cardBack, cardLight, PRICE_ROOM, type CardState } from './card.js';
import { worth, type DelveChoiceModel, type DelveOfferView, type DelveOwnedView } from './model.js';
import { chains, deed, emblem, emblemSizeFor, healthBar, purse, slab, track, type EmblemSize } from './pieces.js';
import { backdrop } from './scene.js';
import type { DelveScreen, DelveUi } from './ui.js';

/** What a choice remembers while it is open. Times are milliseconds of the game's own clock. */
export interface DelveChoiceState {
  /** The card a finger lifted. */
  readonly lifted: number | null;
  /** The card that is being taken, until the server answers. */
  readonly asking: number | null;
  readonly notice: string;
  /** When the cards began to come down; null when they lie open. */
  readonly opened: number | null;
  /** The card that was given, on its way to the others. */
  readonly given: { readonly offer: DelveOfferView; readonly at: number; /** What it was worth before, in permille. */ readonly from: number } | null;
}
export interface DelveChoiceDeeds { readonly touchCard: (slot: number) => void; readonly leave: () => void; readonly hurry: () => void }

const FRAME = 1000 / 15;
/** 0 s the backs come down on their chains, 0.9 s their light creeps out, 1.1 s they turn from left to right, 2.8 s at rest. */
export const REVEAL_MS = 42 * FRAME, CALM_MS = 300, GIVE_MS = 900;
const FLY_MS = 520;
const TURN = [.8, .42, .08, .3, .74, 1] as const;
const FALL = [12, 6, -3, 0] as const;
interface Turning { readonly drop: number; readonly back: boolean; readonly narrow: number; readonly light: number; readonly see: number; readonly there: boolean }
const REST: Turning = { drop: 0, back: false, narrow: 1, light: 1, see: 1, there: true };
/** How the card in place `n` stands `ms` after the cards were called. */
export function turningAt(ms: number, n: number, still: boolean): Turning {
  if (still) { const see = Math.min(3, Math.floor(ms / (CALM_MS / 3)) + 1) / 3; return { ...REST, see, light: see }; }
  const f = Math.floor(ms / FRAME) + 1, t = f - n * 2, s = f - (17 + n * 7);
  if (s >= 9) return REST;
  const drop = t <= 0 ? -480 : t >= 9 ? 0 : t < 5 ? -480 * (1 - t / 5) ** 2 + (t === 4 ? 10 : 0) : FALL[t - 5] ?? 0;
  return { drop, there: t > 0, back: s < 3, see: 1, narrow: s < 0 || s > 5 ? 1 : TURN[s]!, light: s < -4 ? 0 : s < 0 ? .5 : s < 3 ? 1.9 : 1.4 };
}

const headline = (c: DelveUi, x: number, y: number, words: string, large: boolean, colour = '#ffeccb'): void => { c.say(x, y, words, { face: large ? 'display' : 'title', align: 'center', colour }); };
interface Chip { readonly x: number; readonly y: number; readonly s: EmblemSize; readonly step: number }
/** The boons you carry in one row, as large as the room allows. */
function row(x: number, y: number, room: number, count: number, most: number, gap: number): Chip {
  const s = Math.min(most, emblemSizeFor(Math.floor((room + gap) / Math.max(1, count)) - 3)) as EmblemSize;
  return { x, y, s, step: Math.min(s + gap, Math.max(s + 1, Math.floor((room - s) / Math.max(1, count - 1)))) };
}
interface Giving { readonly upgradeId: string; readonly ms: number; readonly from: number }
function carried(c: DelveUi, chip: Chip, owned: readonly DelveOwnedView[], need: string | null, values: boolean, giving: Giving | null): void {
  owned.forEach((boon, n) => {
    const x = chip.x + n * chip.step, fresh = giving?.upgradeId === boon.upgradeId;
    if (fresh && giving.ms < FLY_MS && giving.from === 0) return;
    const counting = fresh ? Math.max(0, Math.min(1, (giving.ms - FLY_MS) / 220)) : 1, permille = fresh ? giving.from + (boon.permille - giving.from) * counting : boon.permille;
    emblem(c, x, chip.y, boon.picture, chip.s, { count: values ? 1 : boon.count, glow: fresh ? giving.ms >= FLY_MS : need !== null && need === boon.picture,
      ...(values && boon.lasting && { value: worth(permille), ...(fresh && { valueColour: '#9fee6a' }) }) });
  });
}
interface Spot { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
interface Hand { readonly state: DelveChoiceState; readonly deeds: DelveChoiceDeeds; readonly model: DelveChoiceModel }

/** Names the cards that can be pressed and answers which one is looked at. */
function pointAt(c: DelveUi, { state, deeds, model }: Hand, spots: readonly Spot[]): number | null {
  let looked: number | null = null;
  model.offers.forEach((offer, n) => {
    const spot = spots[n]!, dear = offer.cost > model.embers;
    const look = c.press({ id: `card.${offer.slot}`, label: `${offer.name}, ${offer.rarity}. ${offer.sentence}${model.shop ? ` ${offer.cost} embers.` : ''}`,
      ...spot, disabled: state.given !== null || state.asking !== null, run: () => { if (state.opened !== null) deeds.hurry(); else deeds.touchCard(offer.slot); } });
    if ((look.hovered || look.focused) && !dear) looked = n;
  });
  if (c.touch || looked === null) { const lifted = model.offers.findIndex(offer => offer.slot === state.lifted); if (lifted >= 0) return lifted; }
  return c.touch ? null : looked;
}
const stateOf = ({ state, model }: Hand, offer: DelveOfferView, looked: boolean, touch: boolean): CardState =>
  state.asking === offer.slot || state.given?.offer.slot === offer.slot ? 'chosen' : state.asking !== null || state.given !== null ? 'waiting'
    : offer.cost > model.embers ? 'poor' : looked ? (touch ? 'chosen' : 'hover') : 'rest';

interface Laying { readonly form: 'tall' | 'row' | 'flat'; readonly spots: readonly Spot[]; readonly rise: number; readonly beam: number | null; readonly quiet: number; readonly bright: number; readonly chip: Chip }
function cards(c: DelveUi, hand: Hand, laid: Laying, looked: number | null): void {
  const { state, model } = hand, { now, still } = c.view, [w, high] = CARD_SIZE[laid.form], h = high + (model.shop && laid.form === 'tall' ? PRICE_ROOM : 0);
  const ms = state.opened === null ? Infinity : now - state.opened, given = state.given === null ? 0 : now - state.given.at;
  const stand = model.offers.map((offer, n) => {
    const turning = ms === Infinity ? REST : turningAt(ms, n, still), mine = state.given?.offer.slot === offer.slot, spot = laid.spots[n]!;
    // the others go dark and up, as the chosen one leaves
    const away = state.given !== null && !mine && !still && !model.shop ? -((given / FLY_MS) ** 2) * (spot.y + h + 60) : 0;
    return { offer, n, turning, mine, x: spot.x, y: Math.round(spot.y - (looked === n && !c.touch ? laid.rise : 0) + turning.drop + away) };
  });
  for (const { offer, n, turning, mine, x, y } of stand) {
    if (offer.cost > model.embers || state.given !== null && !mine && !model.shop || mine && given > 0 && !still) continue;
    const power = (looked === n || state.asking === offer.slot ? laid.bright : laid.quiet) * turning.light;
    if (power > 0) { const before = c.context.globalAlpha; c.context.globalAlpha = before * turning.see; cardLight(c, x, y, w, h, offer.rarity, Math.round(power * 100) / 100); c.context.globalAlpha = before; }
  }
  for (const { offer, n, turning, mine, x, y } of stand) {
    if (!turning.there) continue;
    if (laid.beam !== null && !(mine && given > 0)) chains(c, x, w, laid.beam, y + 2);
    const draw = (): void => { if (turning.back) cardBack(c, x, y, w, h); else card(c, x, y, offer, { form: laid.form, state: stateOf(hand, offer, looked === n, c.touch), ...(!c.touch && { key: String(offer.slot + 1) }), ...(model.shop && { price: offer.cost, embers: model.embers }) }); };
    const { context } = c;
    if (mine && !still) {
      const at = model.owned.findIndex(boon => boon.upgradeId === offer.upgradeId), q = Math.min(1, given / FLY_MS), ease = q * q * (3 - 2 * q), { chip } = laid;
      if (q >= 1 || at < 0) continue;
      const size = 1 + (chip.s / h - 1) * ease, cx = x + w / 2 + (chip.x + at * chip.step + chip.s / 2 - x - w / 2) * ease, cy = y + h / 2 + (chip.y + chip.s / 2 - y - h / 2) * ease;
      context.save(); context.translate(cx, cy); context.scale(size, size); context.translate(-x - w / 2, -y - h / 2); draw(); context.restore();
    } else if (turning.narrow !== 1 || turning.see !== 1) {
      context.save(); context.globalAlpha *= turning.see; context.translate(x + w / 2, 0); context.scale(turning.narrow, 1); context.translate(-x - w / 2, 0); draw(); context.restore();
    } else draw();
  }
}
const givingOf = ({ state }: Hand, now: number): Giving | null => state.given === null ? null
  : { upgradeId: state.given.offer.upgradeId, ms: now - state.given.at, from: state.given.from };
const NOTHING = 'Nothing yet. This is your first.';

/** 1. The room is quiet: three boons, one is yours. */
export function boonScreen(model: DelveChoiceModel, state: DelveChoiceState, deeds: DelveChoiceDeeds): DelveScreen {
  const hand: Hand = { model, state, deeds }, title = 'Choose a boon', sub = `Room ${model.room} of 12 is quiet`, count = model.offers.length;
  const draw = (c: DelveUi): void => {
    const { width: W, height: H } = c, giving = givingOf(hand, c.view.now), tapped = (n: number | null): string => state.notice || (state.asking !== null ? 'One moment' : n === null ? 'Tap a card to lift it' : `Tap ${model.offers[n]!.name} again to take it`);
    if (c.form === 'desk') {
      const low = Math.max(0, 720 - H), up = Math.min(34, low), placed = backdrop(c, `hall-${model.act}`, low > 0 ? up : 0), oy = low > 0 ? -up : Math.round((H - 720) / 2), ox = Math.round((W - 1280) / 2);
      const w = 264, gap = 40, y = oy + 142, spots = model.offers.map((_, n) => ({ x: Math.round((W - w * count - gap * (count - 1)) / 2) + n * (w + gap), y: y - 14, w, h: 398 }));
      const looked = pointAt(c, hand, spots), foot = Math.min(oy + 562, H - (H < 700 ? 118 : 150));
      headline(c, W / 2, oy + (low > 0 ? 38 : 24), title, true); if (low === 0) c.say(W / 2, oy + 58, sub, { align: 'center', colour: '#d8c4b4' });
      const many = model.owned.length > 4, chip = row(ox + (many ? 40 : 196), foot + 32, many ? 420 : 264, model.owned.length, 48, 14);
      const back = (): void => {
        c.shade(0, foot, W, 150, .78); c.say(chip.x, foot + 12, 'You carry', { colour: '#e8c9a0', face: 'bold' });
        if (model.owned.length === 0) c.say(chip.x, foot + 44, NOTHING);
        healthBar(c, ox + 480, foot + 50, 290, model.health); purse(c, ox + 800, foot + 46, model.embers); track(c, ox + 940, foot + 40, 250, model.room, { words: true });
        if (H >= 700) c.say(W / 2, foot + 130, state.notice || (state.asking !== null ? 'One moment' : 'Press 1, 2 or 3, or click a card. Nothing hurries you.'), { align: 'center', colour: state.notice ? '#ffb0a0' : '#d8c4b4' });
      };
      back(); cards(c, hand, { form: 'tall', spots: spots.map(spot => ({ ...spot, y })), rise: 14, beam: placed.y(108), quiet: .8, bright: 1.35, chip }, looked);
      carried(c, chip, model.owned, looked === null ? null : model.offers[looked]!.mate, true, giving);
    } else if (c.form === 'upright') {
      backdrop(c, `hall-${model.act}`);
      const x = Math.round((W - 366) / 2), h = 178, large = H >= 844, spare = Math.max(0, H - 844), tight = H < 760;
      const foot = H < 700 ? 44 : tight ? 112 : 180, top = large ? 82 + Math.round(spare * .3) : tight ? 42 : 74, gap = Math.min(28, Math.max(2, Math.floor((H - foot - top - h * count) / count)));
      const spots = model.offers.map((_, n) => ({ x, y: top + n * (h + gap), w: 366, h })), looked = pointAt(c, hand, spots), fy = H - foot, left = x + 2;
      headline(c, W / 2, tight ? 8 : top - 66, title, true); if (!tight) c.say(W / 2, top - 32, sub, { align: 'center', colour: '#d8c4b4' });
      const chip = row(left, fy + 38, 270, model.owned.length, 44, 8);
      c.shade(0, fy, W, foot, .8); c.say(W / 2, fy + (foot === 44 ? 16 : 10), tapped(looked), { face: 'bold', align: 'center', colour: state.notice ? '#ffb0a0' : BRASS });
      if (foot > 44) { if (model.owned.length === 0) c.say(left, fy + 54, NOTHING); purse(c, x + 280, fy + 48, model.embers, { words: false }); }
      if (foot === 180) { healthBar(c, left, fy + 112, 362, model.health); track(c, x + 28, fy + 138, 310, model.room); }
      cards(c, hand, { form: 'row', spots, rise: 0, beam: null, quiet: .36, bright: .6, chip }, looked);
      if (foot > 44) carried(c, chip, model.owned, looked === null ? null : model.offers[looked]!.mate, true, giving);
    } else {
      backdrop(c, `hall-${model.act}`);
      const w = 216, gap = Math.min(22, Math.max(1, Math.floor((W - 16 - w * count) / Math.max(1, count - 1)))), top = Math.min(60, 50 - Math.round((390 - H) / 2)), foot = Math.max(H - 58, top + 268), many = model.owned.length > 4, wide = W >= 800;
      const spots = model.offers.map((_, n) => ({ x: Math.round((W - w * count - gap * (count - 1)) / 2) + n * (w + gap), y: top, w, h: 268 })), looked = pointAt(c, hand, spots);
      if (top >= 34) headline(c, W / 2, Math.max(5, top - 42), title, false);
      const chip = row(14, foot + 9, many ? (wide ? 390 : 300) : 180, model.owned.length, 40, 6);
      c.shade(0, foot, W, H - foot, .8); if (!many && wide) healthBar(c, 204, foot + 16, 200, model.health); purse(c, wide ? 420 : many ? 330 : 210, foot + 13, model.embers, { words: false });
      c.say(W - 14, foot + 20, tapped(looked), { face: 'bold', align: 'right', colour: state.notice ? '#ffb0a0' : BRASS });
      cards(c, hand, { form: 'flat', spots, rise: 0, beam: null, quiet: .5, bright: .8, chip }, looked); carried(c, chip, model.owned, looked === null ? null : model.offers[looked]!.mate, false, giving);
    }
  };
  return { name: `boon:${model.room}`, draw, key: keysFor(hand) };
}
const keysFor = ({ state, deeds, model }: Hand) => (event: { readonly key: string; readonly repeat?: boolean }): boolean => {
  if (state.opened !== null) { if (event.repeat !== true) deeds.hurry(); return true; }
  const slot = ['1', '2', '3'].indexOf(event.key);
  if (slot < 0) return false;
  if (event.repeat !== true && model.offers.some(offer => offer.slot === slot)) deeds.touchCard(slot);
  return true;
};

/** 2. The Trader sells for embers, for as long as you can pay. */
export function traderScreen(model: DelveChoiceModel, state: DelveChoiceState, deeds: DelveChoiceDeeds): DelveScreen {
  const hand: Hand = { model, state, deeds }, poor = model.offers.every(offer => offer.cost > model.embers), sold = model.offers.length < 3;
  const says = model.offers.length === 0 ? ['“My shelf is bare.', 'Go on, then.”'] : poor ? (sold ? ['“That is all', 'you can pay.”'] : ['“Not enough embers.', 'Come back warmer.”']) : sold ? ['“A good choice.', 'Another?”'] : ['“Embers first.', 'Take your pick.”'];
  const draw = (c: DelveUi): void => {
    const { width: W, height: H } = c, giving = givingOf(hand, c.view.now), place = `stall-${model.act}` as const, busy = state.asking !== null || state.given !== null;
    const leave = (x: number, y: number, w: number): void => deed(c, 'leave', x, y, w, 'Leave', deeds.leave, { h: 46, key: 'Esc', off: busy, label: 'Leave the Trader' });
    const tapped = (n: number | null): string => {
      if (state.notice) return state.notice;
      if (state.asking !== null) return 'One moment';
      const offer = n === null ? undefined : model.offers[n];
      return offer === undefined ? (poor ? 'Leaving costs nothing' : 'Tap a card to lift it') : offer.cost > model.embers ? `${offer.cost - model.embers} embers short` : offer.now === null ? 'Tap again to buy' : `${offer.shortLabel} ${offer.now} to ${offer.next}`;
    };
    const tone = state.notice ? '#ffb0a0' : BRASS;
    if (c.form === 'desk') {
      const low = Math.max(0, 720 - H), up = Math.min(60, low), placed = backdrop(c, place, low > 0 ? up : 0), oy = low > 0 ? -up : Math.round((H - 720) / 2), ox = Math.round((W - 1280) / 2);
      const w = 264, x0 = ox + 428, y = oy + 122, spots = model.offers.map(offer => ({ x: x0 + offer.slot * (w + 18), y: y - 10, w, h: 432 })), looked = pointAt(c, hand, spots), foot = Math.min(oy + 598, H - 122);
      if (low < 30) headline(c, x0 + 414, oy + 18 + (low > 0 ? up : 0), 'The Cellar Trader', true);
      says.forEach((line, n) => c.say(ox + 214, oy + 600 + n * 18, line, { align: 'center', colour: '#ffd9a0', face: 'bold' })); purse(c, ox + 132, Math.min(oy + 650, H - 40), model.embers);
      const chip = row(ox + 444, foot + 34, 320, model.owned.length, 48, 12);
      c.shade(x0, foot, W - x0, 122, .5); c.say(ox + 444, foot + 12, 'You carry', { face: 'bold', colour: '#e8c9a0' }); if (model.owned.length === 0) c.say(ox + 444, foot + 48, 'Nothing yet.');
      healthBar(c, ox + 780, foot + 42, 220, model.health); c.say(ox + 780, foot + 72, state.notice || (poor ? 'Leaving costs nothing.' : 'Then the doors open.'), { colour: state.notice ? '#ffb0a0' : '#d8c4b4' });
      leave(ox + 1050, foot + 32, 200);
      cards(c, hand, { form: 'tall', spots: spots.map(spot => ({ ...spot, y })), rise: 10, beam: placed.y(90), quiet: .5, bright: .9, chip }, looked);
      carried(c, chip, model.owned, looked === null ? null : model.offers[looked]!.mate, true, giving);
    } else if (c.form === 'upright') {
      const x = Math.round((W - 366) / 2), step = H >= 800 ? 186 : 180, foot = H >= 700 ? 68 : 50, top = Math.min(216, H - foot - 3 * step + (step - 178)), small = top < 166;
      backdrop(c, place); const spots = model.offers.map(offer => ({ x, y: top + offer.slot * step, w: 366, h: 178 })), looked = pointAt(c, hand, spots), right = x + 370;
      c.say(right, 12, 'The Cellar', { face: 'title', align: 'right', colour: '#ffeccb' }); c.say(right, 32, 'Trader', { face: 'title', align: 'right', colour: '#ffeccb' });
      if (!small) { slab(c, x + 206, 70, 166, 50, { see: .8 }); says.forEach((line, n) => c.say(x + 289, 80 + n * 18, line, { align: 'center', colour: '#ffd9a0' })); }
      purse(c, small ? x + 4 : x + 280, small ? 12 : 132, model.embers, { words: false });
      c.shade(0, H - foot, W, foot, .8); c.say(x + 2, H - foot + (foot >> 1) - 10, tapped(looked), { face: 'bold', colour: tone }); leave(x + 224, H - (foot + 46 >> 1), 142);
      cards(c, hand, { form: 'row', spots, rise: 0, beam: null, quiet: .3, bright: .5, chip: { x: x + 4, y: H - foot, s: 32, step: 8 } }, looked);
    } else {
      const w = 216, x0 = Math.max(1, Math.min(180, W - 664)), top = Math.max(8, 46 - Math.max(0, 390 - H)), foot = Math.max(H - 62, top + 268);
      backdrop(c, place); const spots = model.offers.map(offer => ({ x: x0 + offer.slot * (w + 5), y: top, w, h: 268 })), looked = pointAt(c, hand, spots);
      if (top >= 28) headline(c, x0 + 324, top - 38 < 4 ? 4 : top - 38, 'The Cellar Trader', false);
      c.shade(0, foot, W, H - foot, .7); purse(c, 14, foot + 16, model.embers); c.say(Math.min(330, W - 420), foot + 24, tapped(looked), { face: 'bold', colour: tone }); leave(W - 152, Math.min(foot + 9, H - 48), 142);
      cards(c, hand, { form: 'flat', spots, rise: 0, beam: null, quiet: .4, bright: .7, chip: { x: 14, y: foot, s: 32, step: 8 } }, looked);
    }
  };
  return { name: `trader:${model.room}`, draw, key: keysFor(hand), escape: () => { if (state.asking === null && state.given === null) deeds.leave(); } };
}
