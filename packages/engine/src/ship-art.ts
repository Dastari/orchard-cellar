import cutter from '../../assets/props/ship_cutter.ship.json' with { type: 'json' };
import ketch from '../../assets/props/ship_ketch.ship.json' with { type: 'json' };
import sloop from '../../assets/props/ship_sloop.ship.json' with { type: 'json' };
import smack from '../../assets/props/ship_smack.ship.json' with { type: 'json' };
import { selectAtlasFrame, type LoadedAsset } from '@orchard/ui';
import { groundSpriteSource } from './ground-light-source.js';
import { artSlot, type ArtSlot } from './lazy-art.js';
import { worldAssetFrameSource } from './world-asset-presentation.js';

/**
 * Sailing ships in sixteen headings (wiki: Decisions/Ship-D1). Every heading is one sheet that holds all its layers, each
 * cut to its own edges, and the data beside it says where a layer lies in the sheet, where it goes and what is drawn over
 * what. A sheet is fetched when a ship with that heading is drawn for the first time.
 */
export type SailSide = 'port' | 'starboard';
export type ShipAnchor = 'up' | 'falling' | 'down' | 'raising';
export interface ShipPose {
  /** 0 to 15, clockwise from north: `headingPicture(heading, 16)` of the sailing model. */
  readonly heading: number;
  /** 0 furled, 1 half set, 2 full: the throttle of the sailing model. */
  readonly sails: 0 | 1 | 2;
  /** The side the sails swing out to: the one the wind blows towards. */
  readonly side: SailSide;
  readonly anchor: ShipAnchor;
  /** Under way: a wake instead of still water. */
  readonly moving: boolean;
  /** Freight on deck: 0 none to 3 as much as fits. A ship with one picture of it shows that. */
  readonly load: 0 | 1 | 2 | 3;
  /** Its net is in the water. */
  readonly net?: boolean;
  /** Rowing boat stowed on deck. Drawn when the ship's sheet defines a `boat` layer. */
  readonly boat?: boolean;
  /** Tiles that a lantern at the stern lights. */
  readonly light?: number;
  /** Any running clock; the flag, the water and the rings round the chain follow it. */
  readonly seconds: number;
}
/** Left, top, width and height in the sheet, then left and top from the ship's turning point. */
export type ShipLayer = readonly [number, number, number, number, number, number];
type Point = readonly [number, number];
export interface ShipHeading {
  readonly asset: string;
  readonly helm: Point;
  readonly berth: Readonly<Record<SailSide, Point>>;
  readonly footprint: readonly Point[];
  readonly order: Readonly<Record<'furled' | SailSide, readonly string[]>>;
  readonly layers: Readonly<Record<string, readonly ShipLayer[]>>;
}
export interface ShipArt { readonly kind: string; readonly headings: readonly ShipHeading[] }

/** Clockwise from north. */
export const SHIP_HEADINGS = ['n', 'nne', 'ne', 'ene', 'e', 'ese', 'se', 'sse', 's', 'ssw', 'sw', 'wsw', 'w', 'wnw', 'nw', 'nnw'] as const;
const shipArt = (data: { readonly kind: string; readonly headings: Readonly<Record<string, unknown>> }): ShipArt =>
  ({ kind: data.kind, headings: SHIP_HEADINGS.map(name => data.headings[name] as ShipHeading) });
export const SLOOP_ART = shipArt(sloop);
/** By the kind of the ship in sailing-ships.json. */
export const SHIP_ART: Readonly<Record<string, ShipArt>> = { orchard_sloop: SLOOP_ART, fishing_smack: shipArt(smack), trading_ketch: shipArt(ketch), mail_cutter: shipArt(cutter) };

export function shipHeading(ship: ShipArt, picture: number): ShipHeading {
  const count = ship.headings.length;
  return ship.headings[((Math.round(picture) % count) + count) % count]!;
}

/** Pictures a second of the layers that move. */
const LAYER_FPS: Readonly<Record<string, number>> = { water_rest: 1.5, water_wake: 4, flag: 6, chain_rings: 2, net: 3 };
const SAIL_SETS = ['furled', 'half', 'full'] as const;

/** What is drawn, from back to front; `helm` is the place of whoever steers. Without `water` the sheet's own foam and shade stay away. */
export function shipLayers(ship: ShipArt, pose: ShipPose, water = true): readonly (ShipLayer | 'helm')[] {
  const heading = shipHeading(ship, pose.heading), result: (ShipLayer | 'helm')[] = [];
  const set = SAIL_SETS[pose.sails], onChain = pose.anchor !== 'up';
  const put = (name: string): void => {
    const pictures = heading.layers[name];
    if (pictures === undefined) return;
    const picture = Math.floor(pose.seconds * (LAYER_FPS[name] ?? 0)) % pictures.length;
    result.push(pictures[(picture + pictures.length) % pictures.length]!);
  };
  for (const part of heading.order[set === 'furled' ? 'furled' : pose.side]) {
    if (part === 'helm') result.push('helm');
    else if (part === 'water') { if (water) put(pose.moving ? 'water_wake' : 'water_rest'); }
    else if (part === 'far' || part === 'near') put(`hull_${part}`);
    else if (part === 'cargo') { for (let level = pose.load; level > 0; level -= 1) { const name = level === 1 ? 'cargo' : `cargo_${level}`; if (heading.layers[name] !== undefined) { put(name); break; } } }
    else if (part === 'net') { if (pose.net === true) put('net'); }
    else if (part === 'boat') { if (pose.boat) put('boat'); }
    else if (part === 'flag') put('flag');
    else if (part === 'anchor') { if (onChain) put('chain_rings'); put(onChain ? 'anchor_down' : 'anchor_up'); }
    else put(set === 'furled' ? `${part}_furled` : `${part}_${set}_${pose.side}`);
  }
  return result;
}

/** The sheet of one heading. Asking for `loaded` starts the download. */
export const shipSheet = (ship: ShipArt, picture: number): ArtSlot => artSlot(shipHeading(ship, picture).asset);

const lastDrawn = new Map<string, number>();
/**
 * Draws a ship with its turning point at `x, y`. `helmsman` draws whoever steers, with the feet at the point it is given.
 * `ship` names this one ship from frame to frame: while the sheet of a new heading is on its way, the ship keeps the last
 * heading that was drawn, so it never blinks. Returns whether a ship was drawn.
 */
export function drawShip(context: CanvasRenderingContext2D, art: ShipArt, pose: ShipPose,
  x: number, y: number, cameraX: number, cameraY: number, zoom: number,
  options: { readonly helmsman?: (x: number, y: number) => void; readonly ship?: string;
    /** False where ship-water.ts draws the sea round the ship. */ readonly water?: boolean;
    /** Only what lies behind people on deck, or only what hangs before them, for a ship that has more people aboard than its helmsman. */ readonly part?: 'under' | 'over';
    readonly sheet?: (picture: number) => LoadedAsset | undefined } = {}): boolean {
  const load = options.sheet ?? ((picture: number) => shipSheet(art, picture).loaded);
  const { ship, helmsman } = options, earlier = ship === undefined ? undefined : lastDrawn.get(ship);
  let shown = pose, sheet = load(pose.heading);
  if (sheet === undefined && earlier !== undefined) { shown = { ...pose, heading: earlier }; sheet = load(earlier); }
  // The turn goes through the headings beside this one next.
  if (ship !== undefined && sheet !== undefined && shown === pose) { load(pose.heading + 1); load(pose.heading - 1); }
  const frame = sheet === undefined ? null : selectAtlasFrame(sheet.metadata, 'sheet', 0);
  if (sheet === undefined || frame === null) return false;
  if (ship !== undefined) lastDrawn.set(ship, shown.heading);
  let over = false;
  for (const layer of shipLayers(art, shown, options.water)) {
    if (layer === 'helm') {
      over = true;
      if (options.part === 'over') continue;
      const [helmX, helmY] = shipHeading(art, shown.heading).helm;
      helmsman?.(x + helmX, y + helmY);
      continue;
    }
    if (options.part !== undefined && over !== (options.part === 'over')) continue;
    const [left, top, width, height, fromX, fromY] = layer, worldX = x + fromX, worldY = y + fromY;
    const part = worldAssetFrameSource(context, sheet, frame,
      whole => ({ image: whole.image, x: whole.x + left, y: whole.y + top, width, height }));
    if (part === null) continue;
    const source = groundSpriteSource(context, part, worldX, worldY);
    // World and camera are rounded separately, as for every other sprite.
    context.drawImage(source.image, source.x, source.y, width, height,
      Math.round(worldX * zoom) - Math.round(cameraX * zoom), Math.round(worldY * zoom) - Math.round(cameraY * zoom), width * zoom, height * zoom);
  }
  return true;
}
