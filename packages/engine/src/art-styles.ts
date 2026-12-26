import type { ArtStyle } from '@orchard/sim/art-styles';
import type { RoomLamp } from '@orchard/sim/room-plan';

/**
 * One colour map for each style of the mage tower's set. Three layers, the first hit wins: light that shines by itself,
 * the set's own ramps, and one rule for every other colour (books, food, cloth), which washes it out and darkens it.
 * A later style costs one more entry in `STYLES`.
 */
const list = (text: string): readonly number[] => text.split(' ').map(hex => Number.parseInt(hex, 16));
/** Outline first, then the ramp from dark to light. */
const OWN = {
  stone: list('1a1328 221a32 3d3350 63566f 8c7f8e b7aaab dcd2c6 f4eddd'), slate: list('0c0f24 10142e 1b2650 294072 3d6196 5f8dba 9cc4dc'),
  teal: list('071a26 08202c 0d3445 155262 1f7780 45aaa0 9fe0cc'), brass: list('28120f 3a1c18 6b3d1c a26a24 d49c36 f2cb5e fff0ac'),
  verdigris: list('08222c 0c2c36 14494e 21706a 3f9c86 7cc8a4 c4ecc8'), rune: list('0a2c46 0b3a58 0f6f92 1cb0c8 5ee6e4 b4fff4 ffffff'),
  violet: list('1a0630 240a3c 4a126c 8a26a8 cc4cd4 f69af0 ffe6ff'), walnut: list('150a14 1c0d18 38191f 5a2a26 7e4030 a65c40 d08a5c'),
  glass: list('0b2434 0d2f44 17505f 24787c 4aa89a 8ed6bc dcfaea'), wax: list('4e3848 7c5a68 b8959a e2ccc0 f8ebda fffaf0 fffffe'),
} as const;
const LIGHTS = { fire: list('ed7614 ffa214 ffc825 fff1a0'), rune: list('1cb0c9 5ee6e5 b4fff5 f4fffd'), hex: list('8a26a9 cc4cd5 f69af1 ffe6fe'), toxin: list('2f9a52 5cd672 b2f79a f0ffdc') } as const;
/** Bone stays bone in every style. */
const BONE = list('2a1626 3b2230 6a4440 977059 c3a17c e6cda4 fff3d6');
const BLACK_WAX = list('07050a 0a080f 14111b 1f1a28 2b2535 3a3346 4e465a');
type Channels = readonly [red: number, green: number, blue: number];
interface StyleColours {
  readonly own: Readonly<Record<keyof typeof OWN, readonly number[]>>;
  readonly lights: Readonly<Record<keyof typeof LIGHTS, readonly number[]>>;
  /** What is left of a colour's own hue, how dark it gets, and its tint. */
  readonly keep: number; readonly dark: number; readonly tint: Channels;
}
const STYLES: Readonly<Record<Exclude<ArtStyle, 'tower' | 'country' | 'castle'>, StyleColours>> = {
  grave: { own: {
    stone: list('100c16 100c16 211c28 3a3440 5a525c 857b7c bdb09c d8ccb0'), slate: list('08070c 0c0a12 17141f 252131 38324a 554d66 8a8198'),
    teal: list('0a0614 0c0716 1c1030 32194e 4e2a72 77489e ab80c8'), brass: list('14110f 1c1814 3e382e 6e6450 a2957a d0c4a2 efe7cc'),
    verdigris: list('080e0c 0c1410 18241a 2a3b28 435638 677a4c 97a670'), rune: list('06160c 0a2412 17502a 32943c 6cd04e b8f884 f2ffd8'),
    violet: list('10061c 180828 2e1048 4c1e70 743a9c a66cca d8b2ec'), walnut: list('070509 0b080d 191318 2b2126 413236 5c4a4a 85706a'),
    glass: list('050c0a 08120e 12221a 1f3828 35573a 5d8254 a2bc88'), wax: BLACK_WAX },
  lights: { fire: list('2c8a30 58c238 a4f064 ecffc4'), rune: list('2f9c3c 6ad850 b4fa86 f4ffdc'), hex: list('5a2a92 8c4cc8 c08cf0 efdcff'), toxin: list('3c8a2a 74c83c b8f070 f0ffcc') },
  tint: [.9, .84, .94], keep: .42, dark: .7 },
  frost: { own: {
    stone: list('0a0d16 0c1018 1a202c 2e3646 4a5464 74808c aab4b8 ccd4d2'), slate: list('05080e 080b13 10151f 1b2331 2a3548 445268 7a8aa0'),
    teal: list('0a0716 0d0918 1b132f 2e214c 473670 6c589a a090c4'), brass: list('12141a 191c22 353a42 5e666e 8e989c c2cac8 e9eee8'),
    verdigris: list('070d14 0b131b 14232d 223a46 385864 5a7e88 92b2b6'), rune: list('041226 08203c 12467a 2a80c0 5cb8ee a8e2ff f0fbff'),
    violet: list('100a20 150f2c 281e4c 413476 6554a2 9484cc cac0ee'), walnut: list('06060b 0a0a10 15151d 24252f 373a46 505663 7a828e'),
    glass: list('040a12 07101a 0e1f30 193650 2c5678 5488ac a4cce0'), wax: BLACK_WAX },
  lights: { fire: list('1a58b0 3c92e6 8cd0ff eefaff'), rune: list('1c74bc 4cb4ee a2e4ff f2fcff'), hex: list('4a44a0 7a78d4 b4b6f4 eceeff'), toxin: list('1c8a9a 44c4cc 9cf0ee ecffff') },
  tint: [.84, .9, 1], keep: .36, dark: .7 },
};
/** The colour of `colour` (`0xRRGGBB`) in a style. */
export type StyleMap = (colour: number) => number;
const same: StyleMap = colour => colour;
function styleMap({ own, lights, keep, dark, tint }: StyleColours): StyleMap {
  const map = new Map<number, number>();
  const pairs = (from: readonly number[], to: readonly number[]) => from.forEach((colour, index) => { if (!map.has(colour)) map.set(colour, to[index]!); });
  for (const name of Object.keys(LIGHTS) as (keyof typeof LIGHTS)[]) pairs(LIGHTS[name], lights[name]);
  for (const name of Object.keys(OWN) as (keyof typeof OWN)[]) pairs(OWN[name], own[name]);
  pairs(BONE, BONE);
  return colour => {
    let answer = map.get(colour);
    if (answer === undefined) {
      const channels: Channels = [colour >> 16, colour >> 8 & 255, colour & 255], grey = channels[0] * .34 + channels[1] * .5 + channels[2] * .16;
      const [red, green, blue] = channels.map((value, index) => Math.round(Math.max(0, Math.min(255, (grey + (value - grey) * keep) * dark * tint[index]!)))) as unknown as Channels;
      map.set(colour, answer = red << 16 | green << 8 | blue);
    }
    return answer;
  };
}
/** The old house in pale colours: walnut for old oak, honey stone for dark stone, grey blue and sage for the cloths. Outline first. */
const COUNTRY: readonly (readonly [from: readonly number[], to: readonly number[]])[] = [
  [list('090508 0e080c 1c1014 2e1a1a 452a24 624034 86614c b08f74'), list('10070d 160b12 2c161b 472627 653a33 865343 aa7558 cf9f7c')],
  [list('0b0b14 13121c 252430 393843 524f59 706b70 928b89 b9b0a4'), list('1c121e 2a1c2a 4d3a42 75605d 9c8779 c1ae95 e0d1b3 f6ecd2')],
  [list('10121c 1b1d28 2f323e 474c57 636a71 82877f a2a394 c6c1ae'), list('1e1a2a 332c3e 575062 807a88 aaa4aa cdc6c2 e8e2d6 fbf7ea')],
  [list('0e050a 14080f 280f1a 421a27 5c2835 794049 9a6466 bf9a92'), list('12141e 1a1d2a 303848 4a566a 6c7a8c 95a2ac c0c8c8 e4e6de')],
  [list('150810 290f1b 431a28 5d2836 7a404a 9b6467 c09a93'), list('341a1a 5c3028 86483a a8664e c48a6a dcb090 f0d8ba')],
  [list('080f10 0a1416 122424 1e3834 2e5046 446a58 6a8c70 a0b494'), list('0c1c22 10262c 1f4442 34635a 528370 7da48a b0c8a6 dfe8c8')],
  [list('181218 241c22 40343a 645450 8a786a ab9a84 c8b99e e4d9c0'), list('322634 5a4650 8a7272 b8a294 d9c8b0 eee2c8 f9f2de fffdf4')],
  [list('0a1012 0e1618 1a2828 2a3e3a 3e564e 587264 7c947e a8b89c'), list('0c1c22 10262c 1f4442 34635a 528370 7da48a b0c8a6 dfe8c8')],
];
/** The old house in the colours of the castle: oak, river stone, red cloth for the red one, blue for the green one, gilt for brass. */
const CASTLE: typeof COUNTRY = [
  [list('090508 0e080c 1c1014 2e1a1a 452a24 624034 86614c b08f74'), list('120808 1a0d0c 351d17 55301f 7b4a2b a06c3f c6965c e6c48c')],
  [list('0b0b14 13121c 252430 393843 524f59 706b70 928b89 b9b0a4'), list('110f17 1a1820 312d33 4c4648 6b635e 8b8276 aca38f cdc4a8')],
  [list('10121c 1b1d28 2f323e 474c57 636a71 82877f a2a394 c6c1ae'), list('16131c 24212a 403b40 5f5956 7e776c 9b9483 b7af98 d2caae')],
  [list('0e050a 14080f 280f1a 421a27 5c2835 794049 9a6466 bf9a92'), list('180509 24080f 48101c 74192a a02a34 c4473f e0705a f2a688')],
  [list('080f10 0a1416 122424 1e3834 2e5046 446a58 6a8c70 a0b494'), list('0a0a24 0e0f34 1a2058 283a86 3e5cb0 6186cc 94b4e2 cfe0f4')],
  [list('1c120c 3a2617 5e4022 86602f ab8445 cfae6e ecd9a4'), list('3a1c18 6b3d1c a26a24 d49c36 f2cb5e ffe89a fffbe0')],
];
const byColour = (table: typeof COUNTRY): StyleMap => { const colours = new Map(table.flatMap(([from, to]) => from.map((colour, index) => [colour, to[index]!] as const))); return colour => colours.get(colour) ?? colour; };
const maps: Partial<Record<ArtStyle, StyleMap>> = { tower: same, country: byColour(COUNTRY), castle: byColour(CASTLE) };
export const artStyleMap = (style: ArtStyle = 'tower'): StyleMap => maps[style] ??= styleMap(STYLES[style as keyof typeof STYLES]);
/** The flames of the old house: candles and the fire on its hearths. */
const HOUSE_FLAMES = list('e0781e f6a42c ffcc4e ffea9a fff8d8');
const SHINING = new Set([...Object.values(LIGHTS).flat(), ...HOUSE_FLAMES]);
/** Whether a colour of the set, before it is turned into a style, shines by itself. */
export const shines = (colour: number): boolean => SHINING.has(colour);
type RoomLight = RoomLamp['light'];
/** What a lamp adds to every colour of a room: red, green, blue, 1 being full. */
const LAMPS: Readonly<Record<ArtStyle, Readonly<Record<RoomLight, Channels>>>> = {
  tower: { warm: [.62, .4, .17], fire: [.75, .4, .12], rune: [.12, .5, .56], hex: [.46, .14, .56], toxin: [.14, .5, .2], day: [.34, .36, .34] },
  grave: { warm: [.3, .6, .2], fire: [.34, .66, .2], rune: [.26, .66, .24], hex: [.42, .2, .62], toxin: [.3, .6, .16], day: [.16, .2, .3] },
  frost: { warm: [.2, .46, .74], fire: [.22, .5, .78], rune: [.18, .5, .78], hex: [.3, .28, .62], toxin: [.12, .52, .6], day: [.16, .22, .34] },
  country: { warm: [.62, .4, .17], fire: [.75, .4, .12], rune: [.12, .5, .56], hex: [.46, .14, .56], toxin: [.14, .5, .2], day: [.34, .36, .34] },
  castle: { warm: [.62, .4, .17], fire: [.75, .4, .12], rune: [.12, .5, .56], hex: [.46, .14, .56], toxin: [.14, .5, .2], day: [.34, .36, .34] },
};
export const roomLight = (light: RoomLight, style: ArtStyle = 'tower'): Channels => LAMPS[style][light];
