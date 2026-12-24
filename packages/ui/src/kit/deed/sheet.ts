import { empty, hand, quill, ribbon, rose, seal, sealPlace, signet, stamp } from './marks.js';
import { border, bullet, creases, paper, plate, plateBand, rule } from './paper.js';
import { deedWidth, deedWrap, DeedPixels, INK, RED, SEPIA } from './pixels.js';

export interface DeedPicture { readonly width: number; readonly height: number; readonly rgba: Uint8ClampedArray }
/** `open`: nobody's land yet. `refused`: no farm can lie here. `sealed`: it has an owner. */
export type DeedState = 'open' | 'refused' | 'sealed';
export interface DeedModel {
  /** Region and parcel. */
  readonly place: string;
  /** The clerk's lines, or the reason why no farm can lie here. */
  readonly lines: readonly string[];
  /** The same in few words, for the small slip. */
  readonly brief: readonly string[];
  readonly price: string;
  readonly state: DeedState;
  /** Written on the line of a sealed deed. */
  readonly owner: string;
  /** The survey drawing with a side of so many pixels, or null while the surveyor is at work. */
  readonly survey: ((side: number) => DeedPicture) | null;
}
/** `tall` and `wide` are the whole sheet, `slip` is its upper end while the rest is still rolled up. */
export type DeedShape = 'tall' | 'wide' | 'slip';
export const DEED_SIZES: Readonly<Record<DeedShape, { readonly width: number; readonly height: number }>> = { tall: { width: 324, height: 604 }, wide: { width: 660, height: 372 }, slip: { width: 374, height: 166 } };
/** On a small phone the slip may be so much narrower. */
export const DEED_SLIP_LEAST = 330;
export const DEED_LAND = { tall: 240, wide: 240, slip: 120 } as const satisfies Record<DeedShape, number>;
/** The three pictures of the moment a deed is granted: the name is written, the stamp comes down, the seal is there. */
export const DEED_STEPS = 3;
/** Side of the coin beside the price. */
export const DEED_COIN = 32;
/** Room at the right and below for the shadow of the sheet. */
export const DEED_SHADOW = 5;

export interface DeedSheet { readonly pixels: DeedPixels; /** Upper left corner of the coin, which is drawn from the game's own art. */ readonly coin: { readonly x: number; readonly y: number } }

const TITLE = 'Deed of Land', blanks = new Map<string, DeedPixels>();
/** What is the same on every sheet of a shape, painted once, with its shadow on the world. Ink sticks to the paper only, never to the shadow. */
function blank(shape: DeedShape, width: number): DeedPixels {
  const key = `${shape}/${width}`, known = blanks.get(key);
  if (known !== undefined) return known.copy();
  const { height } = DEED_SIZES[shape], sheet = paper(width, height, shape === 'slip' ? { seed: 5, rolled: true } : { seed: shape === 'wide' ? 3 : 1 });
  if (shape !== 'slip') border(sheet, 13);
  const shaded = new DeedPixels(width + DEED_SHADOW, height + DEED_SHADOW);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) if (sheet.filled(x, y)) shaded.data[shaded.at(x + 4, y + DEED_SHADOW) + 3] = 100;
  shaded.lay(sheet, 0, 0);
  blanks.set(key, shaded);
  return shaded.copy();
}
function title(sheet: DeedPixels, x: number, y: number, face: 'display' | 'title'): void { sheet.text(x, y, TITLE, { face }); sheet.text(x, y, TITLE.charAt(0), { face, colour: RED }); }
function drawing(sheet: DeedPixels, x: number, y: number, land: number, { survey }: DeedModel): void {
  const band = plateBand(land);
  plate(sheet, x, y, land);
  if (survey === null) { empty(sheet, x + band, y + band, land); return; }
  const { width, height, rgba } = survey(land);
  sheet.lay({ width, height, data: rgba }, x + band, y + band);
}
function price(sheet: DeedPixels, x: number, y: number, amount: string): { readonly x: number; readonly y: number } {
  const coin = { x: x + 46, y: y - 9 };
  sheet.text(x, y, 'Price', { colour: SEPIA }); sheet.text(coin.x + DEED_COIN + 5, y, amount, { face: 'bold' });
  return coin;
}

export function paintDeed(model: DeedModel, shape: DeedShape, { width = DEED_SIZES[shape].width, step = DEED_STEPS - 1 }: { readonly width?: number; readonly step?: number } = {}): DeedSheet {
  const sheet = blank(shape, width), coin = shape === 'slip' ? slip(sheet, model, width) : whole(sheet, model, shape === 'wide', step);
  return { pixels: sheet, coin };
}
function whole(sheet: DeedPixels, model: DeedModel, wide: boolean, step: number): DeedSheet['coin'] {
  const { width, height } = DEED_SIZES[wide ? 'wide' : 'tall'], left = wide ? 320 : 32, room = wide ? 308 : width - 64, middle = left + (room >> 1), top = 28, refused = model.state === 'refused', land = DEED_LAND.tall, side = land + 2 * plateBand(land);
  title(sheet, middle - (deedWidth(TITLE, 'display') >> 1), top, 'display');
  sheet.text(middle, top + 35, model.place, { colour: SEPIA, align: 'center' });
  const mapX = 34, mapY = wide ? (height - side) >> 1 : top + 56;
  drawing(sheet, mapX, mapY, land, model); rose(sheet, mapX + side - 10, mapY + 10, 17);
  creases(sheet, wide ? [height >> 1] : [Math.round(height / 3), Math.round(height * 2 / 3)], wide ? [Math.round(width / 3), Math.round(width * 2 / 3)] : [width >> 1]);
  const foot = height - 132;
  let y = wide ? top + 62 : mapY + side + 12;
  // A last line that has no room above the price stays away rather than run into it.
  for (const line of model.lines) for (const [n, text] of deedWrap(line, room - 10).entries()) {
    if (y + 14 > foot) break;
    if (n === 0) bullet(sheet, left, y + 3, refused ? RED : SEPIA);
    sheet.text(left + 12, y, text, { colour: refused ? RED : INK }); y += 20;
  }
  rule(sheet, left, foot, room);
  const coin = price(sheet, left, foot + 17, model.price), line = foot + 95, sealX = width - 66, sealY = foot + 58;
  sheet.text(left, foot + 45, 'Granted to', { colour: SEPIA });
  for (let x = 0; x < room - 78; x += 1) if (x % 3 < 2) sheet.ink(left + x, line, SEPIA, .8);
  if (model.state !== 'sealed') { sealPlace(sheet, sealX, sealY); if (refused) stamp(sheet, mapX + (side >> 1), mapY + (side >> 1) + 4, 'Refused'); return coin; }
  const end = hand(sheet, left + 8, line - 4, model.owner, room - 92, step === 0 ? .55 : 1);
  if (step === 0) { quill(sheet, left + 10 + end, line - 6); return coin; }
  ribbon(sheet, sealX, sealY); seal(sheet, sealX, sealY, step === 1);
  if (step === 1) signet(sheet, sealX, sealY + 7);
  return coin;
}
/** On a small screen there is no room for the whole sheet while one looks for a place. */
function slip(sheet: DeedPixels, model: DeedModel, width: number): DeedSheet['coin'] {
  const land = DEED_LAND.slip, side = land + 2 * plateBand(land), left = 14 + side + 14, refused = model.state === 'refused';
  drawing(sheet, 14, 14, land, model); rose(sheet, 14 + side - 5, 19, 11);
  if (refused) stampSmall(sheet, 14 + (side >> 1), 14 + (side >> 1));
  title(sheet, left + 6, 16, 'title');
  let y = 42;
  for (const line of model.brief) for (const [n, text] of deedWrap(line, width - left - 26).entries()) {
    if (y > 90) break;
    if (n === 0) bullet(sheet, left, y + 3, refused ? RED : SEPIA);
    sheet.text(left + 12, y, text, { colour: refused ? RED : INK }); y += 20;
  }
  rule(sheet, left, 110, width - left - 20);
  const coin = price(sheet, left, 124, model.price);
  sheet.text(width - 20, 124, 'Unroll', { face: 'bold', colour: '#96400f', align: 'right' });
  return coin;
}
/** Two strokes across a small drawing: a stamp with letters would hide it. */
function stampSmall(sheet: DeedPixels, cx: number, cy: number): void { for (let i = -34; i <= 34; i += 1) for (let k = 0; k < 4; k += 1) { sheet.ink(cx + i, cy + Math.round(i * .8) + k, RED, .8); sheet.ink(cx + i, cy - Math.round(i * .8) + k, RED, .8); } }
