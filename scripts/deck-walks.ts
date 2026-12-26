/**
 * Goes over every end of every deck of a map, in and out, by the movement of the game: on foot, on a horse and with a horse cart
 * (wiki: Architecture/Decks). For changes to the rules of decks, which reach every bridge at once, and for a map before it is published.
 *   npx tsx scripts/deck-walks.ts <map.json>
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { liveMapObjectCollisionObstacles } from '../packages/engine/src/live-map-runtime.js';
import { mapCollision } from '../packages/engine/src/island-walker.js';
import { drive, harness } from '../packages/sim/src/carts/horse-cart.js';
import { deckAt, footTile } from '../packages/sim/src/deck.js';
import {
  activeSurvivalLandmarks, bootstrapContentRegistry, movePlayerAtSpeedPermille, parseMapDocumentV3, PLAYER_HITBOX_FOOT_OFFSET, TILE_SIZE_FIXED as T, TOPSIDE_SPACE_ID,
  type CollisionMap, type Direction, type MapDocumentV3, type PlayerState,
} from '../packages/sim/src/index.js';
import { DECK_STEP, deckCharAt, type DeckEnd, type DeckSide, type MapDeck } from '../packages/sim/src/map-decks.js';

export type Walker = 'foot' | 'horse' | 'cart';
export interface DeckWalk { readonly deck: string; readonly by: Walker; readonly way: 'in' | 'out'; readonly end: string; readonly ok: boolean }
const OUT: Readonly<Record<DeckSide, Direction>> = { n: 'up', e: 'right', s: 'down', w: 'left' }, IN: Readonly<Record<DeckSide, Direction>> = { n: 'down', e: 'left', s: 'up', w: 'right' };
const DEGREES: Readonly<Record<Direction, number>> = { right: 0, up: 90, left: 180, down: 270 } as Readonly<Record<Direction, number>>;
const who = (x: number, y: number, facing: Direction, deck: boolean): PlayerState => ({ position: { x: Math.round(x * T), y: Math.round(y * T) }, facing, moving: false, location: 'estate', ...(deck ? { deck: true as const } : {}) });

/** People and riders: from the middle of the tile before the end onto the tile behind it, and from there back. */
function person(map: CollisionMap, deck: MapDeck, end: DeckEnd, way: 'in' | 'out', by: 'foot' | 'horse'): boolean {
  const [dx, dy] = DECK_STEP[end.side], out = way === 'out', from = out ? [end.tileX, end.tileY] : [end.tileX + dx, end.tileY + dy], ground = by === 'horse' ? { ...map, weight: 'horse' as const } : map;
  let now = who(from[0]! + 0.5, from[1]! + 0.5 + (PLAYER_HITBOX_FOOT_OFFSET + 48) / T, out ? OUT[end.side] : IN[end.side], out);
  for (let step = 0; step < 64; step += 1) {
    now = movePlayerAtSpeedPermille(now, now.facing, ground, by === 'horse' ? 2_000 : 1_000); const [x, y] = footTile(now.position);
    if (out ? now.deck !== true && deckAt(map, x, y) !== deck : now.deck === true && deckAt(map, x, y) === deck && (x === end.tileX && y === end.tileY)) return true;
  }
  return false;
}
/** A cart needs the width of the way: it is tried in the middle and at both sides of the ends that lie next to each other. */
function cart(map: CollisionMap, ends: readonly DeckEnd[], way: 'in' | 'out'): boolean {
  const { side } = ends[0]!, [dx, dy] = DECK_STEP[side], out = way === 'out', facing = out ? OUT[side] : IN[side], sign = out ? -1 : 1, along = dx === 0 ? 'tileX' : 'tileY', first = ends[0]![along], wide = ends.length;
  for (let lane = 0.25; lane <= wide - 0.25; lane += 0.25) for (const far of [2, 1.5, 3]) {
    const x = dx === 0 ? first + lane : ends[0]!.tileX + 0.5 + dx * (0.5 + sign * far), y = dx === 0 ? ends[0]!.tileY + 0.5 + dy * (0.5 + sign * far) : first + lane, { horse, team } = harness({ kind: 'farm', x: x * T, y: y * T, heading: DEGREES[facing], rolled: 0 });
    let now = { player: who(horse.x / T, horse.y / T, facing, out && deckAt(map, ...footTile(horse)) !== undefined), team: { ...team, links: team.links.map(link => ({ ...link, ...(out ? { deck: true } : {}) })) } };
    for (let step = 0; step < 160; step += 1) {
      now = drive(now.player, now.team, facing, map, 1_600);
      if (now.team.links.every(link => (link.deck === true) !== out) && (now.player.deck === true) !== out) return true;
    }
  }
  return false;
}
/** Ends of one side that lie next to each other: one way as wide as they are. */
function ways(deck: MapDeck): readonly (readonly DeckEnd[])[] {
  const list: DeckEnd[][] = [];
  for (const end of [...deck.ends].filter(({ way }) => way === 'level' || way === 'stairs').sort((a, b) => a.side < b.side ? -1 : a.side > b.side ? 1 : a.tileX - b.tileX || a.tileY - b.tileY)) {
    const last = list.at(-1)?.at(-1), [dx] = DECK_STEP[end.side];
    if (last !== undefined && last.side === end.side && last.way === end.way && (dx === 0 ? last.tileY === end.tileY && last.tileX + 1 === end.tileX : last.tileX === end.tileX && last.tileY + 1 === end.tileY)) list.at(-1)!.push(end); else list.push([end]);
  }
  return list;
}
/** Every way over an end, in and out. Carts go on level ways only; a deck that does not bear somebody is not asked for them. */
export function deckWalks(document: MapDocumentV3): readonly DeckWalk[] {
  const map: CollisionMap = { ...mapCollision(document), obstacles: liveMapObjectCollisionObstacles(document) }, walks: DeckWalk[] = [];
  for (const deck of document.decks ?? []) for (const ends of ways(deck)) for (const way of ['in', 'out'] as const) {
    const name = (end: DeckEnd) => `${end.tileX},${end.tileY},${end.side}`;
    for (const by of ['foot', 'horse'] as const) if (by === 'foot' || deck.bears !== 'foot') for (const end of ends) if (deckCharAt(deck, end.tileX, end.tileY) !== '#') walks.push({ deck: deck.id, by, way, end: name(end), ok: person(map, deck, end, way, by) });
    if (deck.bears === undefined && ends[0]!.way === 'level') walks.push({ deck: deck.id, by: 'cart', way, end: ends.map(name).join(' '), ok: cart(map, ends, way) });
  }
  return walks;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const walks = deckWalks(parseMapDocumentV3(readFileSync(process.argv[2]!, 'utf8'), activeSurvivalLandmarks(bootstrapContentRegistry(), TOPSIDE_SPACE_ID))), shut = walks.filter(({ ok }) => !ok);
  for (const { deck, by, way, end } of shut) console.log(`${deck}: nobody gets ${way} over ${end} (${by})`);
  console.log(`${walks.length - shut.length} of ${walks.length} ways over the ends of ${new Set(walks.map(({ deck }) => deck)).size} decks are open`); if (shut.length > 0) process.exitCode = 1;
}
