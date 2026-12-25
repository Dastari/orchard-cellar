import type { SeaContentDefinition, SeaPassageData } from './content/sea-definition.js';
import { AUTHORITY_HZ } from './net-timing.js';
import { SHIP_DATA, headingFacing, headingOf, headingPicture } from './sailing.js';
import type { Direction } from './state.js';

/**
 * Passages (wiki Roadmap/The Crossing North): a ship, or a balloon, that goes to and fro between two places by the clock of the world. Where it is follows
 * from the tick alone, so nothing of it is stored and everybody sees the same one, also from a shore or another ship. Whoever pays rides on it with others.
 */
export interface PassageLeg { readonly spaceId: number; /** Corners in tiles. */ readonly line: readonly (readonly [x: number, y: number])[]; /** The height of the ground it is level with, at each corner; without it, the sea's. */ readonly high?: readonly number[]; /** Tiles from the start to each corner, up and down as well. */ readonly far: readonly number[]; readonly long: number }
export interface SeaPassage extends Omit<SeaPassageData, 'legs'> { readonly legs: readonly PassageLeg[]; readonly long: number }
export interface PassageNow {
  /** Where it lies, or where it goes to. */ readonly end: 0 | 1;
  readonly waiting: boolean;
  /** Ticks until it leaves, or until it is there. */ readonly left: number;
  readonly spaceId: number; /** In tiles. */ readonly x: number; readonly y: number; readonly heading: number;
  /** The height of the ground it is level with here. */ readonly high: number;
  /** Tiles it has gone from the first end. */ readonly way: number;
}
/** This part of the way, at each end, it gathers speed or loses it. */
const START = .08;
/** From so many tiles to each side it takes its heading, so that it turns through a corner. */
const BOW = 3;
const eased = (part: number): number => {
  const most = 1 / (1 - START), slow = (at: number) => most * at * at / (2 * START);
  return part < START ? slow(part) : part > 1 - START ? 1 - slow(1 - part) : slow(START) + (part - START) * most;
};
function along({ line, high, far, long }: PassageLeg, way: number): readonly [x: number, y: number, high: number] {
  const at = Math.max(0, Math.min(long, way)); let leg = 1;
  while (leg < line.length - 1 && far[leg]! < at) leg += 1;
  const [ax, ay] = line[leg - 1]!, [bx, by] = line[leg]!, part = (at - far[leg - 1]!) / (far[leg]! - far[leg - 1]!);
  const up = high?.[leg - 1] ?? 0; return [ax + (bx - ax) * part, ay + (by - ay) * part, up + ((high?.[leg] ?? 0) - up) * part];
}
/** Where the craft of a passage is at a tick of the world, also between two of them. */
export function passageNow({ takes, waits, legs, long }: Pick<SeaPassage, 'takes' | 'waits' | 'legs' | 'long'>, tick: number): PassageNow {
  const rest = waits * AUTHORITY_HZ, go = takes * AUTHORITY_HZ, one = rest + go, time = ((tick % (one * 2)) + one * 2) % (one * 2), back = time >= one, into = back ? time - one : time;
  const waiting = into < rest, from = back ? 1 : 0, end = (waiting ? from : 1 - from) as 0 | 1, part = waiting ? 0 : eased((into - rest) / go), way = (back ? 1 - part : part) * long;
  let leg = 0, before = 0;
  while (leg < legs.length - 1 && way > before + legs[leg]!.long) { before += legs[leg]!.long; leg += 1; }
  const here = legs[leg]!, [x, y, high] = along(here, way - before), a = along(here, way - before - BOW), b = along(here, way - before + BOW), turn = back ? -1 : 1;
  return { end, waiting, left: Math.ceil(waiting ? rest - into : one - into), spaceId: here.spaceId, x: x + .5, y: y + .5, heading: headingOf(Math.round((b[0] - a[0]) * 1_000) * turn, Math.round((b[1] - a[1]) * 1_000) * turn), high, way };
}
/** A place on the track so many tiles before the craft, towards the second end, or behind it: the track goes on straight past its ends. `dir`: where the track leads there. */
export function passageTrack({ legs }: Pick<SeaPassage, 'legs'>, way: number, ahead: number): { readonly x: number; readonly y: number; readonly high: number; readonly dir: 'n' | 'e' | 's' | 'w' } {
  const leg = legs[0]!, at = way + ahead, over = at < 0 ? at : at > leg.long ? at - leg.long : 0, [x, y, high] = along(leg, at); let corner = 1;
  while (corner < leg.line.length - 1 && leg.far[corner]! <= at) corner += 1;
  const [ax, ay] = leg.line[corner - 1]!, [bx, by] = leg.line[corner]!, long = Math.max(1, Math.hypot(bx - ax, by - ay)), dx = (bx - ax) / long, dy = (by - ay) / long;
  return { x: x + .5 + dx * over, y: y + .5 + dy * over, high, dir: Math.abs(dx) >= Math.abs(dy) ? dx < 0 ? 'w' : 'e' : dy < 0 ? 'n' : 's' };
}
/** Where riders look. In a lift they look out. */
export const passageFacing = (craft: SeaPassageData['craft'], heading: number): Direction => craft === 'cage' ? 'down' : headingFacing(heading);
/** Places on deck: right and down from the middle of the craft, in world pixels. The first ones stand aft, by the helm. */
export function passagePlace(craft: SeaPassageData['craft'], heading: number, place: number): readonly [x: number, y: number] {
  if (craft === 'balloon') return [[-4, 0], [4, 0], [0, 1], [-7, 1], [7, 1], [0, -1]][place % 6] as unknown as readonly [number, number];
  if (craft === 'basket') return [place % 2 === 0 ? -5 : 5, 0];
  if (craft === 'cage') return [[-7, 0], [7, 0], [0, 1]][place % 3] as unknown as readonly [number, number];
  if (craft === 'slide') return [0, 0];
  if (craft === 'train') { const [x, y] = [[-6, 0], [6, 0], [0, -3], [0, 3]][place % 2 + (headingFacing(heading) === 'left' || headingFacing(heading) === 'right' ? 0 : 2)]!; return [x!, y!]; }
  const keel = -24 + Math.floor(place / 2) * 13, beam = place % 2 === 0 ? -5 : 5, turn = heading / 65_536 * Math.PI * 2, ahead = [Math.sin(turn), -Math.cos(turn)] as const;
  return [ahead[0] * keel - ahead[1] * beam, (ahead[1] * keel + ahead[0] * beam) * .8];
}

/** Who goes along on a ship that somebody else steers rides on a passage named after that ship. */
export const crewPassage = (boatId: bigint): string => `ship:${boatId}`;
export const crewShip = (passage: string): bigint | null => /^ship:\d+$/u.test(passage) ? BigInt(passage.slice(5)) : null;
export const crewPlaces = (kind: string): number => SHIP_DATA[kind]?.crew ?? 0;
/** Places for the crew, before the helm: two and two along the keel. A ship is drawn with sixteen headings, and its people stand on the one that is drawn. */
export function crewPlace(kind: string, heading: number, place: number): readonly [x: number, y: number] {
  const { length = 0, beam = 0 } = SHIP_DATA[kind]?.hull ?? {}, keel = length * (.04 + Math.floor(place / 2) * .17), across = beam * (place % 2 === 0 ? -.2 : .2), turn = headingPicture(heading, 16) / 16 * Math.PI * 2, ahead = [Math.sin(turn), -Math.cos(turn)] as const;
  return [ahead[0] * keel - ahead[1] * across, (ahead[1] * keel + ahead[0] * across) * .8];
}

/** What of the content this module needs. */
export interface PassageContent { readonly seas?: ReadonlyMap<string, SeaContentDefinition>; readonly spaces: ReadonlyMap<string, { readonly spaceId: number }> }
const known = new WeakMap<object, readonly SeaPassage[]>();
/** Every passage that is open. */
export function seaPassages({ seas, spaces }: PassageContent): readonly SeaPassage[] {
  if (seas === undefined) return [];
  let passages = known.get(seas);
  if (passages === undefined) known.set(seas, passages = [...seas.values()].filter(({ retired }) => retired !== true).flatMap(sea => sea.passages.filter(({ open }) => open).flatMap((data): SeaPassage[] => {
    const legs = data.legs.map(({ space, line, high }): PassageLeg | null => {
      const spaceId = spaces.get(space)?.spaceId, far = [0];
      line.forEach(([x, y], at) => { if (at > 0) far.push(far[at - 1]! + Math.hypot(x - line[at - 1]![0], y - line[at - 1]![1], (high?.[at] ?? 0) - (high?.[at - 1] ?? 0))); });
      return spaceId === undefined ? null : { spaceId, line, ...(high === undefined ? {} : { high }), far, long: far.at(-1)! };
    });
    return legs.every(leg => leg !== null) ? [Object.freeze({ ...data, legs, long: legs.reduce((sum, { long }) => sum + long, 0) })] : [];
  })));
  return passages;
}
export const passageOf = (content: PassageContent, id: string): SeaPassage | null => seaPassages(content).find(passage => passage.id === id) ?? null;
/** The space and the tile where one goes aboard, or ashore. */
export const passageEnd = ({ ends, legs }: Pick<SeaPassage, 'ends' | 'legs'>, end: 0 | 1) => ({ name: ends[end].name, spaceId: legs[end === 0 ? 0 : legs.length - 1]!.spaceId, tileX: ends[end].at[0], tileY: ends[end].at[1] });
/** From so many tiles away one can go aboard. */
export const PASSAGE_REACH = 4;
/** The passage somebody can go aboard from here, or null; `x` and `y` in tiles. The nearest end counts: the two ends of a lift lie above each other, both within reach. */
export function passageNear(content: PassageContent, spaceId: number, x: number, y: number): { readonly passage: SeaPassage; readonly end: 0 | 1 } | null {
  let near: { readonly passage: SeaPassage; readonly end: 0 | 1 } | null = null, least = PASSAGE_REACH;
  for (const passage of seaPassages(content)) for (const end of [0, 1] as const) {
    const at = passageEnd(passage, end), far = Math.hypot(x - at.tileX - .5, y - at.tileY - .5);
    if (at.spaceId === spaceId && (far < least || near === null && far <= least)) { near = { passage, end }; least = far; }
  }
  return near;
}
export const clockWords = (ticks: number): string => { const seconds = Math.max(0, Math.ceil(ticks / AUTHORITY_HZ)); return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`; };
