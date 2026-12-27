import type { SeaContentDefinition, SeaPassageData } from './content/sea-definition.js';
import { AUTHORITY_HZ } from './net-timing.js';
import { SHIP_DATA, headingOf, headingPicture } from './sailing.js';

/**
 * Passages (wiki Roadmap/The Crossing North): a ship, or a balloon, that goes to and fro between two places by the clock of the world. Where it is follows
 * from the tick alone, so nothing of it is stored and everybody sees the same one, also from a shore or another ship. Whoever pays rides on it with others.
 */
export interface PassageLeg { readonly spaceId: number; /** Corners in tiles. */ readonly line: readonly (readonly [x: number, y: number])[]; /** Tiles from the start to each corner. */ readonly far: readonly number[]; readonly long: number }
export interface SeaPassage extends Omit<SeaPassageData, 'legs'> { readonly legs: readonly PassageLeg[]; readonly long: number }
export interface PassageNow {
  /** Where it lies, or where it goes to. */ readonly end: 0 | 1;
  readonly waiting: boolean;
  /** Ticks until it leaves, or until it is there. */ readonly left: number;
  readonly spaceId: number; /** In tiles. */ readonly x: number; readonly y: number; readonly heading: number;
}
/** This part of the way, at each end, it gathers speed or loses it. */
const START = .08;
/** From so many tiles to each side it takes its heading, so that it turns through a corner. */
const BOW = 3;
const eased = (part: number): number => {
  const most = 1 / (1 - START), slow = (at: number) => most * at * at / (2 * START);
  return part < START ? slow(part) : part > 1 - START ? 1 - slow(1 - part) : slow(START) + (part - START) * most;
};
function along({ line, far, long }: PassageLeg, way: number): readonly [number, number] {
  const at = Math.max(0, Math.min(long, way)); let leg = 1;
  while (leg < line.length - 1 && far[leg]! < at) leg += 1;
  const [ax, ay] = line[leg - 1]!, [bx, by] = line[leg]!, part = (at - far[leg - 1]!) / (far[leg]! - far[leg - 1]!);
  return [ax + (bx - ax) * part, ay + (by - ay) * part];
}
/** Where the craft of a passage is at a tick of the world, also between two of them. */
export function passageNow({ takes, waits, legs, long }: Pick<SeaPassage, 'takes' | 'waits' | 'legs' | 'long'>, tick: number): PassageNow {
  const rest = waits * AUTHORITY_HZ, go = takes * AUTHORITY_HZ, one = rest + go, time = ((tick % (one * 2)) + one * 2) % (one * 2), back = time >= one, into = back ? time - one : time;
  const waiting = into < rest, from = back ? 1 : 0, end = (waiting ? from : 1 - from) as 0 | 1, part = waiting ? 0 : eased((into - rest) / go), way = (back ? 1 - part : part) * long;
  let leg = 0, before = 0;
  while (leg < legs.length - 1 && way > before + legs[leg]!.long) { before += legs[leg]!.long; leg += 1; }
  const here = legs[leg]!, [x, y] = along(here, way - before), a = along(here, way - before - BOW), b = along(here, way - before + BOW), turn = back ? -1 : 1;
  return { end, waiting, left: Math.ceil(waiting ? rest - into : one - into), spaceId: here.spaceId, x: x + .5, y: y + .5, heading: headingOf(Math.round((b[0] - a[0]) * 1_000) * turn, Math.round((b[1] - a[1]) * 1_000) * turn) };
}
/** Places on deck: right and down from the middle of the craft, in world pixels. The first ones stand aft, by the helm. */
export function passagePlace(craft: SeaPassageData['craft'], heading: number, place: number): readonly [x: number, y: number] {
  if (craft === 'balloon') return [[-4, 0], [4, 0], [0, 1], [-7, 1], [7, 1], [0, -1]][place % 6] as unknown as readonly [number, number];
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
    const legs = data.legs.map(({ space, line }): PassageLeg | null => {
      const spaceId = spaces.get(space)?.spaceId, far = [0];
      line.forEach(([x, y], at) => { if (at > 0) far.push(far[at - 1]! + Math.hypot(x - line[at - 1]![0], y - line[at - 1]![1])); });
      return spaceId === undefined ? null : { spaceId, line, far, long: far.at(-1)! };
    });
    return legs.every(leg => leg !== null) ? [Object.freeze({ ...data, legs, long: legs.reduce((sum, { long }) => sum + long, 0) })] : [];
  })));
  return passages;
}
export const passageOf = (content: PassageContent, id: string): SeaPassage | null => seaPassages(content).find(passage => passage.id === id) ?? null;
/** The space and the tile where one goes aboard, or ashore. */
export const passageEnd = ({ ends, legs }: Pick<SeaPassage, 'ends' | 'legs'>, end: 0 | 1) => ({ name: ends[end].name, spaceId: legs[end === 0 ? 0 : legs.length - 1]!.spaceId, tileX: ends[end].at[0], tileY: ends[end].at[1] });
/** A sea crossing includes the way home. Losing the last coin or ship must never maroon a traveller. */
export function passageFare(passage: SeaPassage, end: 0 | 1): number {
  return passage.craft === 'ship' && passageEnd(passage, end).spaceId !== 0 && passageEnd(passage, end === 0 ? 1 : 0).spaceId === 0 ? 0 : passage.price;
}

/** From so many tiles away one can go aboard. */
export const PASSAGE_REACH = 4;
export const clockWords = (ticks: number): string => { const seconds = Math.max(0, Math.ceil(ticks / AUTHORITY_HZ)); return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`; };
