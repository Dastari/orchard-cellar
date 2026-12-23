import { cut, grain, mix, plate, type Colour } from '../camp/shapes.js';
import { widthOf, wrapped, wrapWords, type DelveBrush } from './brush.js';
import type { DelveOfferView } from './model.js';
import { crest, emblem, namePlate, priceTag, stones } from './pieces.js';
import { aura, body, FLAME_PICTURES, flames, RIM, rarityWord, STUFF, type DelveRarity, type Stuff } from './stuff.js';
import type { DelveUi } from './ui.js';

export type CardForm = 'tall' | 'row' | 'flat';
export type CardState = 'rest' | 'hover' | 'chosen' | 'poor' | 'waiting';
export const CARD_SIZE: Readonly<Record<CardForm, readonly [number, number]>> = { tall: [264, 384], row: [366, 178], flat: [216, 268] };
/** Room for the price under a tall card. */
export const PRICE_ROOM = 38;
export interface CardOptions { readonly form: CardForm; readonly state: CardState; readonly key?: string; readonly price?: number; readonly embers?: number }

const GOOD = '#9fee6a', DULL = '#9d929c';
/** Now, arrow, then. */
function change(c: DelveBrush, x: number, y: number, w: number, offer: DelveOfferView, S: Stuff, dim: boolean): void {
  const h = 30, good = dim ? DULL : GOOD, foot = mix(S.face, S.f, .35), ground = mix(S.face, '#050308', .45);
  c.fill(x, y, w, h, '#08050a'); c.fill(x + 1, y + 1, w - 1, h - 1, foot); c.fill(x + 1, y + 1, w - 2, h - 2, ground);
  const top = y + Math.round((h - 11) / 2), narrow = w < 215;
  if (!(offer.now !== null && narrow)) c.write(x + 8, top, offer.now !== null || narrow ? offer.shortLabel : offer.label, { colour: dim ? DULL : S.sub });
  let right = x + w - 9;
  right -= c.write(right, top, offer.next, { face: 'bold', colour: good, align: 'right' }) + 6;
  if (offer.now !== null) { c.icon(right - 17, y + Math.round((h - 20) / 2), 'right', dim ? '#6a6070' : S.word); c.write(right - 20, top, offer.now, { colour: dim ? DULL : '#efe4d2', align: 'right' }); }
}
/** The boon card: what it is, what it does, now and after, and how it plays with what you have. */
export function card(c: DelveUi, x: number, y: number, offer: DelveOfferView, { form, state, key, price, embers = 0 }: CardOptions): void {
  const [w, high] = CARD_SIZE[form], { rarity } = offer, S = STUFF[rarity], dim = state === 'poor' || state === 'waiting', shop = price !== undefined;
  const h = high + (shop && form === 'tall' ? PRICE_ROOM : 0), ink = dim ? '#b4a9b0' : '#fff4e2', quiet = dim ? DULL : S.sub;
  body(c, x, y, w, h, rarity, { dim, lit: state === 'chosen' });
  const painting = (layer: string, px: number, py: number, pw: number, ph: number): void => {
    c.fill(px, py, pw, ph, '#17101a');
    if (offer.picture !== null) c.painting(`boons-${form}`, layer, px, py);
    if (dim) c.chill(px, py, pw, ph);
    c.fill(px, py, pw, 1, '#050308'); c.fill(px, py, 1, ph, '#050308'); c.fill(px + 1, py + ph - 1, pw - 1, 1, S.o); c.fill(px + pw - 1, py + 1, 1, ph - 1, S.o);
  };
  /** A tick in the corner of the picture: this one is yours already, with ×2 from the second on. */
  const yours = (right: number, top: number): void => {
    if (offer.stacks < 1) return;
    const count = offer.stacks > 1 ? `×${offer.stacks}` : '', wide = 24 + (count === '' ? 0 : widthOf(count, 'bold') + 5), edge = plate(wide, 24, cut(4)), colour = dim ? DULL : GOOD;
    c.pixels(`delve-yours:${rarity}`, right - wide, top, wide, 24, (i, j) => { const r = edge(i, j); return !r ? null : r.d === 0 ? S.o : r.d === 1 ? (r.l > 0 ? S.l : S.d) : '#120b14'; });
    c.icon(right - wide + 2, top + 2, 'check', colour); if (count !== '') c.write(right - 6, top + 7, count, { face: 'bold', colour, align: 'right' });
  };
  /** The last line: a warning, or how it plays with a boon you own. */
  const tie = (tx: number, ty: number, tw: number, s: 32 | 34, step: number): void => {
    const small = s === 32, indent = small ? 39 : 42, second = small ? 3 : 4;
    if (offer.warning !== null) {
      c.icon(tx + (small ? 0 : 5), ty + 6, 'warn', '#ffc13a');
      const from = small ? 28 : 42, words = wrapWords(offer.warning, tw - from).slice(0, 2);
      words.forEach((line, n) => c.write(tx + from, ty + (words.length > 1 ? second : 11) + n * step, line, { colour: '#ffd98a' }));
      return;
    }
    if (offer.mate === null || offer.tie === null) return;
    emblem(c, tx, ty, offer.mate, s, { dim });
    const words = wrapWords(offer.tie, tw - indent).slice(0, 2);
    words.forEach((line, n) => c.write(tx + indent, ty + (words.length > 1 ? second : small ? 11 : 12) + n * step, line, { colour: quiet }));
  };
  const words = (tx: number, ty: number, tw: number, step: number, most: number): number => { const all = wrapWords(offer.sentence, tw).slice(0, most); all.forEach((line, n) => c.write(tx, ty + n * step, line, { colour: ink })); return all.length; };
  if (form === 'tall') {
    // without a last line the picture grows into its room
    const more = offer.warning !== null || offer.mate !== null ? 0 : 38, top = y + more, left = x + RIM + 9, inner = w - RIM * 2;
    painting(more > 0 ? `${offer.picture}:high` : `${offer.picture}`, x + RIM, y + RIM, inner, 164 + more);
    namePlate(c, x - 5, top + 162, w + 10, offer.name, rarity, { dim, h: 34 });
    stones(c, left, top + 205, rarity, dim); c.write(left + 68, top + 205, rarityWord(rarity), { face: 'bold', colour: dim ? '#a79ca4' : S.word }); yours(x + w - RIM - 5, y + RIM + 5);
    words(left, top + 229, inner - 18, 18, 3); change(c, x + RIM + 7, top + 288, inner - 14, offer, S, dim); tie(x + RIM + 7, top + 327, inner - 14, 34, 17);
    if (shop) priceTag(c, x + w / 2, y + h - 50, price, embers, inner - 14);
    crest(c, x + w / 2, y + 3, rarity, key, dim);
  } else if (form === 'row') {
    const s = 128, left = x + RIM + s + 9, tw = w - RIM * 2 - s - 14;
    painting(`${offer.picture}`, x + RIM, y + RIM, s, h - RIM * 2);
    c.write(left, y + RIM + 6, offer.name, { face: 'title', colour: dim ? '#a79ca4' : S.word });
    stones(c, left, y + RIM + 27, rarity, dim); c.write(left + 66, y + RIM + 27, rarityWord(rarity), { colour: dim ? '#b4a9b0' : S.sub }); yours(x + RIM + 29 + (offer.stacks > 1 ? 24 : 0), y + RIM + 5);
    const count = words(left, y + RIM + 45, tw, 17, 3);
    if (count < 3) tie(left, y + h - RIM - 70 + (count < 2 ? -4 : 0), tw, 32, 16);
    if (shop) priceTag(c, left + tw / 2, y + h - RIM - 34, price, embers, tw); else change(c, left - 2, y + h - RIM - 34, tw + 4, offer, S, dim);
  } else {
    const left = x + RIM + 7, inner = w - RIM * 2;
    painting(`${offer.picture}`, x + RIM, y + RIM, inner, 92);
    namePlate(c, x - 1, y + 98, w + 2, offer.name, rarity, { dim, h: 30 });
    stones(c, left, y + 135, rarity, dim); c.write(left + 66, y + 135, rarityWord(rarity), { face: 'bold', colour: dim ? '#b4a9b0' : S.word }); yours(x + w - RIM - 5, y + RIM + 5);
    const count = words(left, y + 153, inner - 12, 17, 3);
    if (count < 3) tie(left - 2, y + h - RIM - 71 + (count < 2 ? -6 : 0), inner - 8, 32, 16);
    if (shop) priceTag(c, x + w / 2, y + h - RIM - 35, price, embers, inner - 10); else change(c, x + RIM + 5, y + h - RIM - 34, inner - 10, offer, S, dim);
  }
}
/** The light behind a card, with the fire on a golden one. */
export function cardLight(c: DelveUi, x: number, y: number, w: number, h: number, rarity: DelveRarity, power: number): void {
  aura(c, x, y, w, h, rarity, power);
  if (rarity === 'legendary' && power > 0) flames(c, x + 14, y + 3, w - 28, power, c.view.still ? 0 : Math.floor(c.view.now / 125) % FLAME_PICTURES);
}
/** The back: black boards, and the mark of the cellar, a cask end with a key hole that looks at you. */
export function cardBack(c: DelveBrush, x: number, y: number, w: number, h: number): void {
  body(c, x, y, w, h, 'common', { face: '#170f16' });
  const S = STUFF.common, W = w - RIM * 2 - 2, H = h - RIM * 2 - 2, m = Math.floor(w / 2) - RIM - 1, n = Math.floor(h / 2) - RIM - 1, R = Math.min(w, h) * .33;
  c.pixels('delve-back', x + RIM + 1, y + RIM + 1, W, H, (i, j): Colour | null => {
    const X = i - m, Y = j - n, d = Math.hypot(X, Y);
    if (d > R + 9) { const q = wrapped(X + 400, 26); return q === 0 ? '#0a060c' : q === 1 ? '#2a1a22' : grain(Y + 500, X + 300, 3, 200) < 0 ? '#120b12' : null; }
    if (d > R + 7) return '#08050a';
    if (d > R + 2) return X + Y < 0 ? '#7a8398' : '#343950';
    if (d > R + 1) return '#08050a';
    const eye = Math.hypot(X, Y + 7);
    if (eye < 9 || (Y > -2 && Y < 20 && Math.abs(X) < 3 + (Y + 2) * .2)) return eye < 3.4 ? '#e05a1c' : '#050307';
    if (eye < 11.4) return '#b98a5a';
    const k = wrapped(X + 300, 21);
    return k === 0 ? '#1a0d11' : k === 1 ? S.m : grain(Y + 500, X + 300, 9, 200) < 0 ? S.d : S.s;
  });
}
