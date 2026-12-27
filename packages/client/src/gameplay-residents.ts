import {
  GUARD_LANTERN,
  hearthInteriorNativePlacements,
  hearthInteriorForSpace,
  type ContentRegistry,
  type Direction,
  type NpcContentDefinition,
} from '@orchard/sim';
import { roomPlanHomes } from '@orchard/sim/living/room-homes';
import { drawPlayerFigure, withPlayerArt } from '@orchard/engine/player-figure';
import { actorPose, carriedLook, drawFigurePortrait, facesLeft, lookSheets, outfitLook, wardrobeArt, wardrobeFigures, type ActorMotion, type FigureFinish, type Wardrobe, type WardrobeDensity, type WardrobeLook } from '@orchard/ui/wardrobe';

/** Somebody put together from the wardrobe, like a player: by their own data (`outfit`), or one of the villagers below. */
export interface ResidentLook {
  readonly figure: WardrobeLook;
  /** What they do on the spot. Only villagers have drawings for it. */
  readonly task?: NonNullable<ActorMotion['task']>;
}
type Shirt = 'orange' | 'green' | 'blue' | 'purple' | 'red' | 'white_brown';
type Trousers = 'black' | 'blue' | 'white_brown' | 'green' | 'red';
interface Villager {
  /** With another drawing in their data they are shown as that drawing. */
  readonly actorAsset: string;
  readonly work: ResidentLook;
  readonly doing: ReadonlyMap<string, ResidentLook>;
}
/**
 * One of the people of the village. Head and hat are a drawing of their own, `head_<id>`; shirt and trousers have their
 * colours. On the way they wear dark trousers and shoes, and in bed a white shirt.
 */
function villager(id: string, actorAsset: string, tool: string, shirt: Shirt, pants: Trousers, way: { shirt?: Shirt; shoes?: string; eyes?: string } = {}): readonly [string, Villager] {
  const clothes = (top: Shirt, legs: Trousers, shoes: string, task?: string): WardrobeLook => ({
    skin: actorAsset.startsWith('npc_cf_desert_') ? 'brown' : 'light', eyes: way.eyes ?? 'dark', hair: null, shirt: `farmer_${top}`, pants: `farmer_${legs}`, shoes,
    worn: { head: { piece: `head_${id}` }, body: { piece: `body_villager_${top}` }, ...(legs === 'green' || legs === 'red' ? { legs: { piece: `legs_villager_${legs}` } } : {}) },
    ...(task === undefined ? {} : { task }),
  });
  const work: ResidentLook = { figure: clothes(shirt, pants, 'brown') };
  return [`npc:${id}`, { actorAsset, work, doing: new Map<string, ResidentLook>([
    ['working', { figure: clothes(shirt, pants, 'brown', tool), task: 'work' }],
    ['eat', { figure: clothes(shirt, pants, 'brown', 'apple'), task: 'eat' }],
    ['wash', { figure: clothes(shirt, pants, 'brown', 'cloth'), task: 'wash' }],
    ['sit', { figure: work.figure, task: 'sit' }],
    ['walking', { figure: clothes(way.shirt ?? shirt, 'black', way.shoes ?? 'black') }],
    ['sleep', { figure: clothes('white_brown', pants, 'none'), task: 'lie' }],
  ]) }];
}

export const villagers: ReadonlyMap<string, Villager> = new Map([
  villager('willow_innkeeper', 'npc_cf_bartender_katy', 'spoon', 'white_brown', 'red', { shirt: 'purple', shoes: 'brown', eyes: 'green' }),
  villager('delve_quartermaster', 'npc_cf_miner_mike', 'ledger', 'orange', 'black'),
  villager('farmer_bob', 'npc_cf_farmer_bob', 'trowel', 'green', 'black'),
  villager('fisherman_fin', 'npc_cf_fisherman_fin', 'ledger', 'orange', 'green'),
  villager('willow_archivist', 'npc_cf_witch', 'ledger', 'purple', 'black'),
  villager('willow_harbour_guide', 'npc_cf_desert_person_01', 'ledger', 'blue', 'white_brown'),
  villager('willow_resident_farmer', 'npc_cf_desert_trader_02', 'trowel', 'red', 'white_brown'),
  villager('willow_resident_orchard', 'npc_cf_desert_person_02', 'trowel', 'green', 'red'),
  villager('willow_storekeeper', 'npc_cf_desert_trader_01', 'ledger', 'orange', 'white_brown'),
  villager('willow_furnisher', 'npc_cf_desert_person_03', 'hammer', 'red', 'black'),
  villager('willow_resident_reader', 'npc_cf_desert_person_04', 'ledger', 'purple', 'blue'),
  villager('marlow', 'npc_cf_bartender_bruno', 'ledger', 'white_brown', 'black'),
  villager('willow_cook', 'npc_cf_chef_chloe', 'spoon', 'white_brown', 'blue'),
  villager('willow_carpenter', 'npc_cf_lumberjack_jack', 'hammer', 'red', 'black'),
  villager('willow_resident_gardener', 'npc_cf_farmer_buba', 'trowel', 'green', 'blue'),
  villager('willow_smith', 'npc_cf_miner_mike', 'hammer', 'blue', 'black'),
]);

type ResidentSignal = {
  wanderDirection: string;
  moving: boolean;
  residentAction?: string;
  residentMood?: string;
};

const activities = new Map([
  ['meal', 'eat'],
  ['eating', 'eat'],
  ['service', 'working'],
  ['washing', 'wash'],
  ['rest', 'sit'],
  ['resting', 'sit'],
  ['break', 'sit'],
  ['sitting', 'sit'],
  ['lying', 'sleep'],
  ['sleeping', 'sleep'],
  ['travel', 'walking'],
]);

export function residentActivity(npc: ResidentSignal): string {
  const direction = npc.wanderDirection;
  if (direction.startsWith('fish') || direction === 'sleep' || direction === 'blocked') return direction;
  if (npc.moving || direction === 'walking') return 'walking';
  const action = npc.residentAction || direction;
  return activities.get(action) ?? action;
}

const intentions = new Map([
  ['eat', 'Time for a bite.'],
  ['working', 'Back to work.'],
  ['wash', 'Just washing up.'],
  ['sit', 'Taking a breather.'],
  ['sleep', 'Zzz...'],
  ['walking', 'On my way.'],
  ['blocked', "I can't get through."],
  ['fish', 'Waiting for a bite.'],
]);

export function residentAside(definition: NpcContentDefinition | null, npc: ResidentSignal) {
  const activity = residentActivity(npc);
  if (!npcLook(definition, activity)) return;
  // Only what is wrong is worth a word: most of them are well most of the day, and would all say the same.
  const mood = npc.residentMood === 'low' ? "I'm worn out." : '';
  const intent = intentions.get(activity.startsWith('fish') ? 'fish' : activity);
  if (activity === 'sleep') return intent;
  return [mood, intent].filter(Boolean).join(' ') || undefined;
}

/**
 * What stands in the bubble of somebody: a line of their own, or else what they are doing. Whoever sleeps, is worn out
 * or cannot get through says that first.
 */
export function residentWords(definition: NpcContentDefinition | null, npc: ResidentSignal, ownLine: () => string | undefined): string | undefined {
  const pressing = npc.residentMood === 'low' || !!npc.residentAction && residentActivity(npc) === 'sleep' || npc.wanderDirection === 'blocked';
  return (pressing ? residentAside(definition, npc) : undefined) ?? ownLine() ?? residentAside(definition, npc);
}

/** As long as any other speech bubble stands. */
const REMARK_SHOWN_MS = 6_000;
/** Somebody who steps out of reach and back, or speaks to others in between, hears nothing new from them at once. */
const REMARK_REST_MS = 60_000;
/** And the same words not for a good while. */
const SAME_WORDS_REST_MS = 600_000;

/** What everybody near has said to this player, and when. */
export class SpokenRemarks {
  readonly #people = new Map<string, { words: string; since: number; readonly said: Map<string, number> }>();
  /** The words in the bubble of the one person who speaks now, if any. */
  shown(speaker: string, words: string, now: number): string | undefined {
    const person = this.#people.get(speaker), age = person === undefined ? Infinity : now - person.since;
    if (person !== undefined && age < REMARK_SHOWN_MS) return person.words;
    if (age < REMARK_REST_MS || now - (person?.said.get(words) ?? -Infinity) < SAME_WORDS_REST_MS) return undefined;
    const said = person?.said ?? new Map<string, number>();
    for (const [old, at] of said) if (now - at >= SAME_WORDS_REST_MS) said.delete(old);
    said.set(words, now); this.#people.set(speaker, { words, since: now, said });
    return words;
  }
}

const nightclothes = new WeakMap<WardrobeLook, WardrobeLook>();
/** In bed the hat hangs on its nail and the hands are empty. */
function undressed(look: WardrobeLook): WardrobeLook {
  let bare = nightclothes.get(look);
  if (!bare) {
    const { skin, eyes, hair, beard, shirt, pants, shoes } = look;
    bare = { skin, hair, shirt, pants, shoes, ...(eyes === undefined ? {} : { eyes }), ...(beard === undefined ? {} : { beard }) };
    nightclothes.set(look, bare);
  }
  return bare;
}

export function npcLook(definition: NpcContentDefinition | null, activity: string): ResidentLook | undefined {
  if (!definition || (definition.ai.kind !== 'stationary' && definition.ai.kind !== 'fishing_cycle')) return;
  const figure = definition.outfit && outfitLook(definition.outfit), action = activities.get(activity) ?? activity;
  // Somebody put to sleep at work lies there in their own clothes.
  if (figure) return action === 'asleep' ? { figure, task: 'lie' } : { figure: action === 'sleep' ? undressed(figure) : figure };
  const person = villagers.get(definition.id);
  if (!person || definition.actorAsset !== person.actorAsset) return;
  return person.doing.get(action) ?? person.work;
}

const figuresWithLantern = new WeakMap<WardrobeLook, { readonly lit: ResidentLook; readonly out: ResidentLook }>();
/** With the lantern a player carries in the hand, burning or out. Whoever sleeps or has their hands full keeps what they have. */
export function lanternLook(look: ResidentLook, lit: boolean): ResidentLook {
  if (look.task !== undefined || look.figure.held === undefined) return look;
  let both = figuresWithLantern.get(look.figure);
  if (both === undefined) {
    const holding = (burns: boolean): ResidentLook => ({ figure: { ...look.figure, held: carriedLook(GUARD_LANTERN, burns)! } });
    figuresWithLantern.set(look.figure, both = { lit: holding(true), out: holding(false) });
  }
  return lit ? both.lit : both.out;
}

type Point = { x: number; y: number };
export type PlayerAnchor = Point & { lift?: number; deck?: boolean; hand?: Point; tip?: Point; holding?: boolean };
// Row of the chin in the 64 px idle frame, whose feet stand on row 47.
const SLEEPER_CHIN = 32;
const bedsByRegistry = new WeakMap<ContentRegistry, Map<number, ReadonlyMap<string, number>>>();
/** Residents rest from the floor tile below their bed. Returns the pillow
 * position to draw them at, or null when no authored bed stands there. */
export function residentPillow(registry: ContentRegistry, spaceId: number, x: number, y: number): Point | null {
  let spaces = bedsByRegistry.get(registry);
  if (!spaces) bedsByRegistry.set(registry, (spaces = new Map()));
  let beds = spaces.get(spaceId);
  if (!beds) {
    const interior = hearthInteriorForSpace(registry, spaceId);
    // A double bed's left pillow sits two pixels further inside its frame.
    beds = new Map((interior ? hearthInteriorNativePlacements(registry, interior) : [])
      .filter((item) => item.shape.id.endsWith('_bed'))
      .map((item) => [item.tileX + ':' + item.tileY, item.shape.width % 2 === 0 ? 2 : 0]));
    // Beds of planned rooms are one tile wide and stand on the grid.
    if (!interior) beds = new Map(roomPlanHomes(registry).filter((home) => home.spaceId === spaceId).flatMap(({ furniture }) => furniture)
      .filter(({ kind }) => kind.endsWith('_bed')).map(({ tileX, tileY }) => [tileX + ':' + tileY, 0]));
    spaces.set(spaceId, beds);
  }
  const tileX = Math.floor(x / 16);
  const tileY = Math.floor(y / 16);
  // The bed's foot meets the top of this tile; its covers begin 19 px higher.
  const inset = beds.get(tileX + ':' + (tileY - 1));
  return inset === undefined ? null : { x: tileX * 16 + 8 + inset, y: tileY * 16 - 19 + 47 - SLEEPER_CHIN };
}
export type SeatFacing = 'down' | 'up' | 'left' | 'right';
/** Against the foot of the seat: the floor under somebody who sits, by the side they look to. */
const ON_SEAT: Readonly<Record<SeatFacing, readonly [x: number, y: number]>> = { down: [0, 4], up: [0, -1], left: [-3, 0], right: [3, 0] };
export function drawSeatedResident(context: CanvasRenderingContext2D, look: ResidentLook | undefined, seat: { readonly x: number; readonly foot: number; readonly facing: SeatFacing }, clock: number,
  cameraX: number, cameraY: number, scale: number) {
  const [right, lower] = ON_SEAT[seat.facing];
  return look && drawFigure(context, { figure: look.figure, task: 'sit' }, seat.x + right, seat.foot + lower, seat.facing, false, clock, cameraX, cameraY, scale);
}
export function drawTuckedResident(context: CanvasRenderingContext2D, look: ResidentLook | undefined, pillow: Point,
  cameraX: number, cameraY: number, scale: number) {
  return look && drawFigure(context, { figure: look.figure }, pillow.x, pillow.y, 'down', false, 0, cameraX, cameraY, scale, TUCKED);
}

/** Keep the front-facing head, lower its eyelids and leave the rest under the covers. The picture is native or at 2x. */
const TUCKED: FigureFinish = { key: 'tucked', apply: (rgba, width) => {
  const unit = width / 64, copy = (fromX: number, fromY: number, toX: number, toY: number) => {
    for (let row = 0; row < unit; row += 1) {
      const from = ((fromY * unit + row) * width + fromX * unit) * 4;
      rgba.copyWithin(((toY * unit + row) * width + toX * unit) * 4, from, from + unit * 4);
    }
  };
  for (const eye of [29, 33]) { copy(eye, 29, eye, 30); copy(31, 29, eye, 29); }
  rgba.fill(0, (SLEEPER_CHIN + 1) * unit * width * 4);
} };

/** Where somebody sits or lies on the ground, against where they stand. */
const DOWN: Readonly<Partial<Record<NonNullable<ResidentLook['task']>, readonly [x: number, y: number]>>> = { sit: [0, 8], lie: [-3, 12] };
const clothesOf = ({ work, doing }: Villager, wardrobe: Wardrobe) => new Set([work, ...doing.values()].flatMap(({ figure }) => lookSheets(figure, wardrobe)));
/** Resolves when everything that villagers wear and work with is here, for tests and proof pictures. */
export async function warmResidentSheets(density: WardrobeDensity = 1): Promise<void> {
  const wardrobe = await wardrobeArt.load();
  await Promise.all([...new Set([...villagers.values()].flatMap((person) => [...clothesOf(person, wardrobe)]))].map((sheet) => wardrobeArt.request(sheet, density)));
}
const dressed = new Set<string>();
/** Fetches all that a villager wears through the day at once, so that nobody waits for clothes when they change them. */
function fetchClothes({ figure }: ResidentLook) {
  const { wardrobe } = wardrobeArt, head = figure.worn?.head?.piece;
  if (wardrobe === undefined || head === undefined || dressed.has(head)) return;
  dressed.add(head);
  const person = villagers.get(head.replace('head_', 'npc:'));
  if (person) for (const sheet of clothesOf(person, wardrobe)) wardrobeArt.has(sheet);
}

function drawFigure(context: CanvasRenderingContext2D, look: ResidentLook, x: number, y: number, facing: Direction, moving: boolean, clock: number,
  cameraX: number, cameraY: number, zoom: number, finish?: FigureFinish) {
  const { figure, task } = look;
  fetchClothes(look);
  const [right, lower] = (task && DOWN[task]) ?? [0, 0], place = { x: x + right, y: y + lower, cameraX, cameraY, zoom };
  const pose = actorPose(figure, { facing, moving, frame: clock, ...(task === undefined ? {} : { task }) }, wardrobeArt.wardrobe);
  return withPlayerArt(context, figure, () => drawPlayerFigure(context, figure, pose, facesLeft(facing), place, finish ? { finish } : {}));
}

export function drawResidentPortrait(context: CanvasRenderingContext2D, look: ResidentLook | undefined, rect: Point & { width: number; height: number }) {
  return look !== undefined && drawFigurePortrait(context, wardrobeFigures, look.figure, rect);
}

/** Undefined = the drawings are not here yet, and the caller shows the whole sheet of the person. */
export function drawWorldResident(context: CanvasRenderingContext2D, look: ResidentLook | undefined, x: number, y: number, facing: Direction, moving: boolean, clock: number,
  cameraX: number, cameraY: number, scale: number) {
  return look && drawFigure(context, look, x, y, facing, moving, clock, cameraX, cameraY, scale);
}
