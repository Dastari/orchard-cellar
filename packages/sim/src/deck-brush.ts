/** The brush for decks (wiki: Architecture/Decks): floor and parapets painted at a height, ways up at their edges, and what is wrong
 * with a deck. It only knows maps, neither a screen nor a tool.
 *
 * Tiles of one height that touch are one deck. Where new floor meets land as high as itself, people walk over by themselves; any other way up is drawn
 * over the edge. What cannot be built is refused in plain words. */
import { bridgePrefab, bridgePrefabId } from './bridge-prefabs.js';
import type { BridgeDeck } from './bridge-set.js';
import type { HousePicture } from './house-prefabs.js';
import { DECK_SIDES, DECK_SIZE_MAX, DECK_STEP, DECKS_MAX, deckEndOutside, deckStairs, deckTiles, deckWalkable, type DeckEnd, type MapDeck } from './map-decks.js';
import { mapCellKey, resolvedMapCellAt } from './map-document.js';
import { terrainDocumentForMapV3, type MapDocumentV3, type MapObjectInstance } from './map-document-v3.js';
import type { MapPoint } from './map-editing.js';

export interface DeckChoice {
  readonly ink: 'floor' | 'wall' | 'gone';
  readonly height: number;
  /** What the floor looks like, or null for a floor that things of the map draw. */
  readonly look: BridgeDeck | null;
  /** The heaviest it carries. Left out, carts. */
  readonly bears?: 'foot' | 'horse';
}
export type DeckStroke = { readonly ok: true; readonly document: MapDocumentV3; /** Tiles that changed. */ readonly tiles: readonly MapPoint[] } | { readonly ok: false; readonly why: string };
type Own = { char: string; height: number; id: string | null; bears: MapDeck['bears'] };
type Ground = (tileX: number, tileY: number) => { readonly elevation: number; readonly water: boolean } | null;

const byTile = (a: string, b: string): number => { const [ax, ay] = pointOf(a), [bx, by] = pointOf(b); return ay - by || ax - bx; };
const pointOf = (key: string): readonly [number, number] => key.split(',').map(Number) as unknown as readonly [number, number];
export function deckGround(document: MapDocumentV3): Ground {
  const terrain = terrainDocumentForMapV3(document);
  return (tileX, tileY) => {
    if (tileX < 0 || tileY < 0 || tileX >= document.width || tileY >= document.height) return null;
    const { elevation, surface } = resolvedMapCellAt(terrain, tileX, tileY);
    return { elevation, water: surface === 'water' };
  };
}
const FLOOR = 'deck-floor-';
/** The names of the pieces that the brush lays as a floor: one for each tile. */
export const deckFloorId = (tileX: number, tileY: number): string => `${FLOOR}${tileX}-${tileY}`;

/** The tiles of all decks of a map, and the ways onto them. */
function ownTiles(document: MapDocumentV3): { readonly tiles: Map<string, Own>; readonly ends: DeckEnd[] } {
  const tiles = new Map<string, Own>(), ends: DeckEnd[] = [];
  for (const deck of document.decks ?? []) {
    for (const { tileX, tileY, floor, step } of deckTiles(deck)) tiles.set(mapCellKey(tileX, tileY), { char: step ? '/' : floor ? '.' : '#', height: deck.height, id: deck.id, bears: deck.bears });
    ends.push(...deck.ends);
  }
  return { tiles, ends };
}
/** Decks out of tiles: whatever touches at one height is one. Each keeps its name as long as any of its tiles does. */
function gather(tiles: ReadonlyMap<string, Own>, ends: readonly DeckEnd[]): readonly MapDeck[] | string {
  const left = new Set([...tiles.keys()].sort(byTile)), decks: MapDeck[] = [], names = new Set<string>(), keeps = new Set([...tiles.values()].map(({ id }) => id));
  for (const first of left) {
    left.delete(first);
    const { height } = tiles.get(first)!, group = [first];
    for (const key of group) { const [x, y] = pointOf(key); for (const side of DECK_SIDES) { const [dx, dy] = DECK_STEP[side], next = mapCellKey(x + dx, y + dy); if (left.has(next) && tiles.get(next)!.height === height) { left.delete(next); group.push(next); } } }
    const points = group.map(pointOf), tileX = Math.min(...points.map(([x]) => x)), tileY = Math.min(...points.map(([, y]) => y)), wide = Math.max(...points.map(([x]) => x)) - tileX + 1, high = Math.max(...points.map(([, y]) => y)) - tileY + 1;
    if (wide > DECK_SIZE_MAX || high > DECK_SIZE_MAX) return `A deck is ${DECK_SIZE_MAX} tiles long at most.`;
    let id = group.map(key => tiles.get(key)!.id).find(own => own !== null && !names.has(own)) ?? null;
    if (id === null) { const base = `deck-${tileX}-${tileY}`; id = base; for (let more = 2; names.has(id) || keeps.has(id); more += 1) id = `${base}-${more}`; }
    names.add(id);
    const all = new Set(group), bears = group.map(key => tiles.get(key)!.bears), rows = Array.from({ length: high }, (_, down) => Array.from({ length: wide }, (_unused, across) => { const key = mapCellKey(tileX + across, tileY + down); return all.has(key) ? tiles.get(key)!.char : ' '; }).join(''));
    const own = ends.filter(end => { const out = deckEndOutside(end), outside = all.has(mapCellKey(out.tileX, out.tileY)); return all.has(mapCellKey(end.tileX, end.tileY)) && deckWalkable(tiles.get(mapCellKey(end.tileX, end.tileY))!.char) && (end.way === 'door' ? !outside || tiles.get(mapCellKey(out.tileX, out.tileY))!.char === '#' : !outside); });
    decks.push({ id, tileX, tileY, height, rows, ends: own, ...(bears.includes('foot') ? { bears: 'foot' as const } : bears.includes('horse') ? { bears: 'horse' as const } : {}) });
  }
  return decks.length > DECKS_MAX ? `A map has ${DECKS_MAX} decks at most.` : decks;
}
function withDecks(document: MapDocumentV3, decks: readonly MapDeck[]): MapDocumentV3 {
  if (decks.length > 0) return { ...document, decks };
  const bare = { ...document }; delete (bare as { decks?: unknown }).decks; return bare;
}
/** Where floor meets land as high as itself, people walk over. */
function levelEnds(ground: Ground, tiles: ReadonlyMap<string, Own>, floor: Iterable<string>): DeckEnd[] {
  const ends: DeckEnd[] = [];
  for (const key of floor) {
    const own = tiles.get(key); if (own?.char !== '.') continue;
    const [tileX, tileY] = pointOf(key);
    for (const side of DECK_SIDES) {
      const [dx, dy] = DECK_STEP[side], out = ground(tileX + dx, tileY + dy);
      if (!tiles.has(mapCellKey(tileX + dx, tileY + dy)) && out !== null && !out.water && out.elevation === own.height) ends.push({ tileX, tileY, side, way: 'level' });
    }
  }
  return ends;
}

/** The floor pieces of all tiles whose picture hangs on the tiles that changed. */
function layFloor(document: MapDocumentV3, tiles: ReadonlyMap<string, Own>, changed: ReadonlySet<string>, look: BridgeDeck | null, pictures: HousePicture): MapDocumentV3 {
  const near = new Set<string>([...changed].flatMap(key => { const [x, y] = pointOf(key); return [key, mapCellKey(x, y - 1), mapCellKey(x, y + 1)]; })), names = new Map([...near].map(key => { const [x, y] = pointOf(key); return [deckFloorId(x, y), key]; }));
  const old = new Map<string, MapObjectInstance>(), rest = document.objects.filter(object => { const key = names.get(object.id); if (key === undefined) return true; old.set(key, object); return false; });
  const revisions = new Map(document.prefabs.map(({ id, revision }) => [id, revision])), prefabs = [...document.prefabs], added: MapObjectInstance[] = [];
  for (const key of [...near].sort(byTile)) {
    const own = tiles.get(key), was = old.get(key); if (own?.char !== '.') continue;
    const name = changed.has(key) ? look : was === undefined ? null : /^bridge-deck-(.+)-\d+$/u.exec(was.prefabId)?.[1] ?? null; if (name === null) continue;
    const [tileX, tileY] = pointOf(key), open = (dy: number): boolean => tiles.get(mapCellKey(tileX, tileY + dy))?.char !== '.', edge = open(-1) ? open(1) ? 3 : 0 : open(1) ? 2 : 1;
    const piece = { asset: `prop_bridge_deck_${name}`, frame: edge * 4 + ((Math.imul(tileX * 73 + 11, tileY * 151 + 7) >>> 5) & 3), layer: 'ground' as const, solid: false }, prefabId = bridgePrefabId(piece);
    let prefabRevision = revisions.get(prefabId);
    if (prefabRevision === undefined) { const prefab = bridgePrefab(piece, pictures); prefabs.push(prefab); revisions.set(prefabId, prefabRevision = prefab.revision); }
    added.push({ quarterTurns: 0, flipX: false, enabled: true, id: deckFloorId(tileX, tileY), prefabId, prefabRevision, tileX, tileY, elevation: own.height, layer: 'ground' });
  }
  return { ...document, prefabs, objects: [...rest, ...added] };
}

/** Paints floor or parapet at a height, or takes away what is there. Land as high as the floor or higher stays land: a stroke may run from hill to hill. */
export function paintDeck(document: MapDocumentV3, points: readonly MapPoint[], { ink, height, look, bears }: DeckChoice, pictures: HousePicture): DeckStroke {
  const { tiles, ends } = ownTiles(document), ground = deckGround(document), changed = new Set<string>(), fresh = new Set<string>();
  let other = false;
  for (const { tileX, tileY } of points) {
    const key = mapCellKey(tileX, tileY), was = tiles.get(key);
    if (ink === 'gone') { if (tiles.delete(key)) changed.add(key); continue; }
    const below = ground(tileX, tileY);
    if (below === null || below.elevation > height || (below.elevation === height && !below.water)) continue;
    if (was !== undefined && was.height !== height) { other = true; continue; }
    if (was?.char !== '.') fresh.add(key);
    tiles.set(key, { char: ink === 'floor' ? '.' : '#', height, id: was?.id ?? null, bears }); changed.add(key);
  }
  if (changed.size === 0) return { ok: false, why: ink === 'gone' ? 'There is no deck here.' : other ? 'A deck at another height is here already.' : 'A deck hangs over lower ground or over water. Choose a greater height.' };
  const decks = gather(tiles, [...ends, ...(ink === 'floor' ? levelEnds(ground, tiles, fresh) : [])].filter((end, at, all) => all.findIndex(same => same.tileX === end.tileX && same.tileY === end.tileY && same.side === end.side) === at));
  if (typeof decks === 'string') return { ok: false, why: decks };
  return { ok: true, document: layFloor(withDecks(document, decks), tiles, changed, look, pictures), tiles: [...changed].map(key => { const [tileX, tileY] = pointOf(key); return { tileX, tileY }; }) };
}

/** Opens or closes the edge between two tiles: from lower ground first stairs, then a ladder, then nothing; from land of the same height a way or none. */
export function turnDeckEnd(document: MapDocumentV3, from: MapPoint, to: MapPoint): DeckStroke {
  const { tiles, ends } = ownTiles(document), floor = ({ tileX, tileY }: MapPoint): boolean => deckWalkable(tiles.get(mapCellKey(tileX, tileY))?.char);
  let inside = from, outside = to;
  if (from.tileX === to.tileX && from.tileY === to.tileY) {
    const free = DECK_SIDES.map(side => ({ tileX: from.tileX + DECK_STEP[side][0], tileY: from.tileY + DECK_STEP[side][1] })).filter(({ tileX, tileY }) => !tiles.has(mapCellKey(tileX, tileY)));
    if (!floor(from) || free.length !== 1) return { ok: false, why: 'Draw over the edge of a deck: from its floor to the ground, or the other way.' };
    outside = free[0]!;
  } else if (!floor(from)) { inside = to; outside = from; }
  const side = DECK_SIDES.find(name => inside.tileX + DECK_STEP[name][0] === outside.tileX && inside.tileY + DECK_STEP[name][1] === outside.tileY), out = deckGround(document)(outside.tileX, outside.tileY);
  if (side === undefined || !floor(inside) || tiles.has(mapCellKey(outside.tileX, outside.tileY))) return { ok: false, why: 'Draw over the edge of a deck: from its floor to the ground, or the other way.' };
  const { height } = tiles.get(mapCellKey(inside.tileX, inside.tileY))!, at = ends.findIndex(end => end.tileX === inside.tileX && end.tileY === inside.tileY && end.side === side && end.way !== 'door'), was = ends[at];
  if (out === null || out.water || out.elevation > height) return { ok: false, why: out?.water ? 'Nobody can stand on the water before this edge.' : 'The land outside is higher than the deck.' };
  const way = out.elevation === height ? was === undefined ? 'level' : null : was === undefined ? 'stairs' : was.way === 'stairs' ? 'ladder' : null, next = ends.filter((_, index) => index !== at);
  if (way !== null) next.push({ tileX: inside.tileX, tileY: inside.tileY, side, way });
  const decks = gather(tiles, next); if (typeof decks === 'string') return { ok: false, why: decks };
  return { ok: true, document: withDecks(document, decks), tiles: [inside] };
}

/** One deck out of floor and parapet, by tile, with the ways over to land of its height; null when it is not one piece. */
export function deckOfTiles(document: MapDocumentV3, chars: ReadonlyMap<string, '.' | '#' | '/'>, height: number, name: string): MapDeck | null {
  const tiles = new Map([...chars].map(([key, char]): [string, Own] => [key, { char, height, id: name, bears: undefined }])), decks = tiles.size === 0 ? [] : gather(tiles, levelEnds(deckGround(document), tiles, tiles.keys()));
  return typeof decks === 'string' || decks.length !== 1 ? null : decks[0]!;
}

/** What is wrong with the decks of a map, in plain words, with the places. */
export function deckFaults(document: MapDocumentV3): readonly { readonly id: string; readonly words: string; readonly tiles: readonly MapPoint[] }[] {
  if (document.decks === undefined) return [];
  const ground = deckGround(document), faults: { id: string; words: string; tiles: MapPoint[] }[] = [];
  for (const deck of document.decks) {
    const all = [...deckTiles(deck)], say = (words: string, tiles: readonly MapPoint[]): void => { if (tiles.length > 0) faults.push({ id: deck.id, words, tiles: tiles.map(({ tileX, tileY }) => ({ tileX, tileY })) }); };
    if (deck.ends.length === 0) say('Nobody gets onto this deck. Let it touch land of its height, or draw a way up over its edge.', all);
    say('Land grows through this deck.', all.filter(({ tileX, tileY }) => { const below = ground(tileX, tileY); return below !== null && (below.elevation > deck.height || (below.elevation === deck.height && !below.water)); }));
    const stairs = deckStairs(deck), steps = new Set(stairs.flatMap(stair => stair.tiles.map(({ tileX, tileY }) => mapCellKey(tileX, tileY))));
    say('No way leads up these steps. A stair begins at a way up over the edge of the deck.', all.filter(({ step, tileX, tileY }) => step === true && !steps.has(mapCellKey(tileX, tileY))));
    say('This stair does not reach the ground: it needs one tile for each step.', stairs.filter(({ end, from }) => { const out = deckEndOutside(end); return ground(out.tileX, out.tileY)?.elevation !== from; }).map(({ end }) => end));
    say('This way onto the deck leads nowhere.', deck.ends.filter(end => {
      if (end.way === 'door') return false;
      const out = deckEndOutside(end), below = ground(out.tileX, out.tileY);
      return below === null || below.water || (end.way === 'level' ? below.elevation !== deck.height : below.elevation >= deck.height);
    }));
  }
  return faults;
}
