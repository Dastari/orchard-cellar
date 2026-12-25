/** Bridges for any river and any road (wiki: Art/Art Bible/Bridges). A bridge is made of pieces one tile wide: an end on each bank, arches or
 * piers between them, the way on top, and small lanterns. This file says which piece stands on which tile; the map stores them as ordinary objects.
 *
 * An arch spans one, two or three tiles. In the middle stand threes, and where they do not come out even, both ends get the same smaller arch: a
 * bridge looks the same from both banks, and no arch is ever cut. */
import { BRIDGE_SIDE_ENDS, BRIDGE_SIDE_ROWS } from './bridge-rows.js';

/** Stone: arches with a wall on both sides. Oak: planks and rails on piers of the stone of the place. */
export const BRIDGE_KINDS = ['stone', 'oak'] as const;
export type BridgeKind = typeof BRIDGE_KINDS[number];
/** The stone of the place: that of the houses and walls that stand there. */
export const BRIDGE_PLACES = ['village', 'quay', 'tower', 'old', 'farm', 'desert', 'cinder', 'fell', 'fortress', 'palace'] as const;
export type BridgePlace = typeof BRIDGE_PLACES[number];
export const BRIDGE_PLACE_LABELS: Readonly<Record<BridgePlace, string>> = {
  village: 'Village: house stone', quay: 'Quay: blue-grey blocks', tower: 'Tower hill: ash stone', old: 'Old wall: dark stone', farm: 'Farm: field stone', desert: 'Desert: mud brick', cinder: 'Volcanic: basalt', fell: 'High lands: grey granite',
  fortress: 'Fortress: river stone', palace: 'Palace: cream stone',
};
/** What one walks on. A stone bridge carries the paving of the road that arrives. */
export const BRIDGE_DECKS = ['brick', 'setts', 'yard', 'worn', 'tower', 'old', 'desert', 'cinder', 'oak', 'palm', 'burnt', 'fell', 'fortress', 'palace'] as const;
export type BridgeDeck = typeof BRIDGE_DECKS[number];
const STONE_DECK: Readonly<Record<BridgePlace, BridgeDeck>> = { village: 'brick', quay: 'setts', tower: 'tower', old: 'old', farm: 'yard', desert: 'desert', cinder: 'cinder', fell: 'fell', fortress: 'fortress', palace: 'palace' };
const PLANKS: Readonly<Record<BridgePlace, BridgeDeck>> = { village: 'oak', quay: 'oak', tower: 'oak', old: 'oak', farm: 'oak', desert: 'palm', cinder: 'burnt', fell: 'oak', fortress: 'oak', palace: 'oak' };
const ROAD_DECK: Readonly<Record<string, BridgeDeck>> = { village_brick: 'brick', village_setts: 'setts', village_yard: 'yard', village_worn: 'worn' };
/** The way on a bridge: planks on oak, else the road that arrives (its paving family), else what the place lays. */
export const bridgeDeck = (kind: BridgeKind, place: BridgePlace, road?: string | null): BridgeDeck => kind === 'oak' ? PLANKS[place]
  : road !== undefined && road !== null && Object.hasOwn(ROAD_DECK, road) ? ROAD_DECK[road]! : STONE_DECK[place];

/** From lanterns at the two ends to some on the way as well. */
export const BRIDGE_LONG = 7;
export interface BridgePlan {
  readonly kind: BridgeKind; readonly place: BridgePlace; readonly deck: BridgeDeck;
  /** The road runs from north to south, across a river that runs from west to east. */
  readonly along: boolean;
  /** The first tile of water in the west (or north), and of the road the row in the north (or the column in the west). */
  readonly tileX: number; readonly tileY: number;
  /** Tiles of water from bank to bank, and tiles of road from wall to wall. */
  readonly span: number; readonly width: number;
  readonly lanterns?: boolean;
  /** It crosses a valley: its way lies so many steps over the land (`BRIDGE_HIGH`), and people pass through its arches. */
  readonly high?: boolean;
}
export interface BridgePiece {
  readonly asset: string; readonly frame: number; readonly tileX: number; readonly tileY: number;
  /** The way lies on the ground; everything else stands. */
  readonly layer: 'ground' | 'objects';
  /** Its foot stops people: the walls, but neither the way nor the lanterns on the walls. */
  readonly solid: boolean;
  /** The foot of a pier on the land below. It stops people there: at the left border of its tile, at the right one, or at both. */
  readonly pier?: 'left' | 'right' | 'both';
}

/** The pictures of a bridge hang two steps of the land from its way to the foot of its piers: so deep is the valley that it crosses. */
export const BRIDGE_HIGH = 2;
const PIERS = ['left', 'right', 'both'] as const;

/** The arches from bank to bank, in tiles. */
export function bridgeSpans(span: number): readonly number[] {
  if (!Number.isInteger(span) || span < 1) throw new RangeError('a bridge crosses at least one tile');
  if (span <= 3) return [span];
  const end = span % 3 === 0 ? [] : [span % 3 === 1 ? 2 : 1], threes = (span - 2 * (end[0] ?? 0)) / 3;
  return [...end, ...Array.from({ length: threes }, () => 3), ...end];
}
/** The piece over tile `at` of the water: `first` and `last` are the banks, `a321` is the third tile of an arch of three in its second drawing. */
export function bridgePieceAt(span: number, at: number): string {
  if (at < 0) return at === -1 ? 'first' : '-';
  if (at >= span) return at === span ? 'last' : '+';
  let from = 0;
  for (const [index, arch] of bridgeSpans(span).entries()) { if (at < from + arch) return `a${arch}${at - from}${index % 2}`; from += arch; }
  throw new RangeError('no piece of the bridge');
}
const ACROSS = ['a100', 'a101', 'a200', 'a210', 'a201', 'a211', 'a300', 'a310', 'a320', 'a301', 'a311', 'a321'];
const byName = (rows: readonly (readonly string[])[]): ReadonlyMap<string, number> => new Map(rows.flatMap((names, frame) => names.map(name => [name, frame] as const)));
const ROWS = byName(BRIDGE_SIDE_ROWS), ENDS = byName(BRIDGE_SIDE_ENDS);
/** One of the four drawings of a deck tile: always the same one for the same tile. */
const drawing = (tileX: number, tileY: number): number => (Math.imul(tileX * 73 + 11, tileY * 151 + 7) >>> 5) & 3;

/** Where lanterns stand on a long bridge besides its ends: on every second pier, in tiles from the first bank. */
export function bridgeMiddleLanterns(span: number): readonly number[] {
  if (span < BRIDGE_LONG) return [];
  const piers: number[] = []; let at = 0;
  for (const arch of bridgeSpans(span).slice(0, -1)) piers.push(at += arch);
  return piers.length < 3 ? piers.slice(-1) : piers.filter((_, index) => index % 2 === (piers.length >> 1) % 2);
}

/** Every piece of a bridge, in the order in which they lie on each other. */
export function bridgePieces(plan: BridgePlan): readonly BridgePiece[] {
  const { kind, place, deck, along, tileX, tileY, span, width } = plan, set = `prop_bridge_${kind}_${place}_`, pieces: BridgePiece[] = [];
  if (!Number.isInteger(width) || width < 1) throw new RangeError('the way over a bridge is at least one tile wide');
  /** `at` counts along the bridge from the first tile of water, `side` across it from the first tile of the way. */
  const put = (asset: string, frame: number, at: number, side: number, layer: BridgePiece['layer'] = 'objects', solid = false): void => {
    pieces.push({ asset, frame, tileX: along ? tileX + side : tileX + at, tileY: along ? tileY + at : tileY + side, layer, solid });
  };
  for (let side = 0; side < width; side += 1) for (let at = -1; at <= span; at += 1) {
    const edge = width === 1 ? 3 : side === 0 ? 0 : side === width - 1 ? 2 : 1, tile = along ? drawing(tileX + side, tileY + at) : drawing(tileX + at, tileY + side);
    put(`prop_bridge_deck_${deck}`, (along ? 16 : 0) + edge * 4 + tile, at, side, 'ground');
  }
  if (plan.high === true) {
    if (along) throw new RangeError('a high bridge runs from west to east');
    let at = 0;
    for (const arch of bridgeSpans(span)) {
      for (let tile = 0; tile < arch; tile += 1, at += 1) {
        const left = tile === 0 && at > 0, right = tile === arch - 1 && at < span - 1, pier = left ? right ? 'both' : 'left' : right ? 'right' : null; if (pier === null) continue;
        for (let side = -1; side <= width; side += 1) pieces.push({ asset: `${set}pier`, frame: PIERS.indexOf(pier) + (side === width ? PIERS.length : 0), tileX: tileX + at, tileY: tileY + side, layer: 'ground', solid: true, pier });
      }
    }
  }
  const middle = plan.lanterns === false ? [] : bridgeMiddleLanterns(span), oak = kind === 'oak' ? 1 : 0;
  if (!along) {
    for (const [name, side] of [['back', -1], ['front', width]] as const) for (let at = -1; at <= span; at += 1) {
      const end = at === -1 ? 0 : at === span ? 1 : null;
      if (end !== null) put(`${set}${name}_end`, end, at, side, 'objects', true); else put(`${set}${name}${plan.high === true && name === 'front' ? '_open' : ''}`, ACROSS.indexOf(bridgePieceAt(span, at)), at, side, 'objects', true);
    }
    if (plan.lanterns !== false) {
      put('prop_bridge_lantern_far', oak * 2, -1, -1); for (const at of middle) put('prop_bridge_lantern_far', oak * 2 + 1, at, -1);
      put('prop_bridge_lantern_near', oak, span, width);
    }
    return pieces;
  }
  for (const [name, side] of [['left', -1], ['right', width]] as const) for (let at = -2; at <= span; at += 1) {
    const row = [-1, 0, 1, 2].map(step => bridgePieceAt(span, at + step)).join('.'), end = at === -1 || at === span, frame = (end ? ENDS : ROWS).get(row);
    if (frame === undefined) throw new Error(`the bridge has no row ${row}`);
    put(`${set}${name}${end ? '_end' : ''}`, frame, at, side, 'objects', true);
  }
  if (plan.lanterns !== false) {
    put('prop_bridge_lantern_side', oak * 2, -1, -1); put('prop_bridge_lantern_side', oak * 2 + 1, span, width);
    // In turn on both sides, so that the whole way is lit.
    for (const [index, at] of middle.entries()) put('prop_bridge_lantern_side', 4 + oak * 2 + (index % 2 === 0 ? 1 : 0), at, index % 2 === 0 ? width : -1);
  }
  return pieces;
}
