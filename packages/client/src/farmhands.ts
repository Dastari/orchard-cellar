import { ANIMAL_CARE_REACH_FIXED, FIXED_UNITS_PER_PIXEL, type ContentRegistry, type Direction } from '@orchard/sim';
import { placeableObjectDefinition } from '@orchard/sim/crafting';
import { runtimeItemDefinition } from '@orchard/sim/content/runtime';
import { farmhandDayWage, farmhandRules, INSIDE_HUT, newFarmhand, nextFarmhandJob, paidDays, pursePaid, type FarmhandState } from '@orchard/sim/farmhands';
import { barnDoor } from '@orchard/sim/livestock';
import { aboutRealTime, DAY_MINUTES } from '@orchard/sim/calendar-pace';
import { drawPlayerFigure, withPlayerArt } from '@orchard/engine/player-figure';
import { actorPose, facesLeft, wardrobeArt, type ActorMotion, type WardrobeLook } from '@orchard/ui/wardrobe';
import { forkMotion } from './gameplay-people-life.js';
import type { WorldInteraction } from './world-interactions.js';

/** The hired hands of a farm on the screen: who they are, how they work, and what E offers at their hut. */
export interface Farmhand extends FarmhandState { readonly hutId: bigint; readonly npcId: bigint; readonly variant: number }
/** The hands on a farm. Its own people know the pay box and the basket; anybody else only what one sees. */
export function shownFarmhands(seen: Iterable<{ readonly hutId: bigint; readonly npcId: bigint; readonly variant: number; readonly job: string; readonly load: string }>, own: Iterable<Farmhand>): readonly Farmhand[] {
  const known = new Map([...own].map((hand) => [hand.hutId, hand]));
  return [...seen].map((hand) => known.get(hand.hutId) ?? { ...newFarmhand(), hutId: hand.hutId, npcId: hand.npcId, variant: hand.variant, job: hand.job, why: '', carryKind: hand.load });
}
interface Hut { readonly id: bigint; readonly kind: string; readonly definitionId: string; readonly tileX: number; readonly tileY: number; readonly spaceId: number; readonly carriedBy?: unknown }

const person = (skin: string, style: string, colour: string, shirt: string, pants: string, worn: NonNullable<WardrobeLook['worn']>, beard?: string): WardrobeLook => ({
  skin, hair: { style, colour }, ...(beard === undefined ? {} : { beard: { style: beard, colour } }), shirt: `farmer_${shirt}`, pants: `farmer_${pants}`, shoes: 'brown', worn,
});
const HAT = { piece: 'head_straw_hat' }, OVERALLS = { piece: 'body_overalls' }, BRACES = { piece: 'body_flannel_braces' }, BOOTS = { piece: 'feet_gumboots' };
/** Six people, so that no farm has the same hand twice. */
export const FARMHAND_PEOPLE: readonly WardrobeLook[] = [
  person('light', 'curly_short', 'brown', 'white_brown', 'blue', { head: HAT, body: OVERALLS, feet: BOOTS }),
  person('brown', 'twin_braids', 'black', 'green', 'white_brown', { head: { piece: 'head_bandana' }, feet: BOOTS }),
  person('light', 'balding', 'grey', 'blue', 'black', { body: BRACES, feet: BOOTS }, 'full'),
  person('tan', 'bun', 'black', 'orange', 'blue', { head: HAT, body: BRACES }),
  person('light', 'ponytail', 'ginger', 'purple', 'black', { body: OVERALLS, feet: BOOTS }),
  person('light', 'bob', 'blonde', 'green', 'white_brown', { head: { piece: 'head_wool_hat' }, body: BRACES }),
];
type Tool = 'can_tin' | 'pitchfork' | 'basket_fruit';
const toolOf = (hand: Pick<Farmhand, 'job' | 'carryKind'>): Tool | undefined =>
  hand.job === 'water' ? 'can_tin' : hand.job === 'feed' && (hand.carryKind === 'hay' || hand.carryKind === '') ? 'pitchfork' : hand.job === 'rest' ? undefined : 'basket_fruit';
const looks = new Map<string, WardrobeLook>();
/** Who this is, with what the work needs in the hand. The same hand always gives the same look. */
export function farmhandLook(hand: Pick<Farmhand, 'variant' | 'job' | 'carryKind'>): WardrobeLook {
  const tool = toolOf(hand), who = hand.variant % FARMHAND_PEOPLE.length, key = `${who}|${tool ?? ''}`;
  let look = looks.get(key);
  if (look === undefined) looks.set(key, look = tool === undefined ? FARMHAND_PEOPLE[who]! : { ...FARMHAND_PEOPLE[who]!, held: { design: tool } });
  return look;
}
/** What the body does: water runs from the can, hay goes on the fork, arms reach into a tree, and all else is done low at the ground. */
export function farmhandMotion(activity: string, facing: Direction, moving: boolean, frame: number): ActorMotion {
  const plain = { facing, moving, frame };
  if (moving || !activity.startsWith('work_')) return plain;
  const work = activity.slice('work_'.length);
  if (work === 'water') return { ...plain, action: { kind: 'water', frame: frame % 6 } };
  if (work === 'hay' || work === 'rack') return forkMotion(plain, frame);
  if (work === 'tree') return { ...plain, cast: { gesture: frame % 6 < 4 ? 'call' : 'thrust', released: false } };
  return { ...plain, low: true, frame: Math.floor(frame / 2) };
}
export function drawFarmhand(context: CanvasRenderingContext2D, hand: Farmhand, activity: string, x: number, y: number, facing: Direction, moving: boolean, frame: number, cameraX: number, cameraY: number, zoom: number): void {
  const look = farmhandLook(hand), pose = actorPose(look, farmhandMotion(activity, facing, moving, frame), wardrobeArt.wardrobe);
  withPlayerArt(context, look, () => drawPlayerFigure(context, look, pose, facesLeft(facing), { x, y, cameraX, cameraY, zoom }));
}

/** The picture of a hut: the sign of its work, and light in the evening while its hand is at home. */
export const hutLook = (hand: Pick<Farmhand, 'job'> | undefined, inside: boolean, hour: number): string => {
  const sign = hand === undefined || hand.job === 'rest' ? 'base' : hand.job;
  return inside && hour >= 17 && hour < 23 ? `${sign}_lit` : sign;
};

const WORK: Readonly<Record<string, string>> = { rest: 'rest', water: 'water the field', pick: 'pick what is ripe', carry: 'carry goods to the chest', feed: 'feed the animals and gather eggs' };
/** What a hand says when somebody asks how it goes. */
export function farmhandWords(registry: ContentRegistry, hand: FarmhandState): string {
  const goods = hand.carryCount > 0 ? ` I still have ${hand.carryCount} ${(runtimeItemDefinition(registry, hand.carryKind)?.displayName ?? hand.carryKind).toLowerCase()} with me.` : '';
  const why: Readonly<Record<string, string>> = {
    no_job: 'I have nothing to do. Choose my work on the board beside the door.', night: 'It is late. I go on in the morning.', no_pay: 'My pay box is empty. I work again when there is a wage in it.',
    no_chest: 'I need a chest near my hut to put things in.', chest_full: 'The chest is full.', no_hay: 'There is no hay in the chest near my hut.', nothing_to_do: 'All is done here for now.',
  };
  return (why[hand.why] ?? `I ${WORK[hand.job] ?? 'work'}.`) + goods;
}

export interface FarmhandView {
  readonly registry: ContentRegistry; /** How long a day lasts in real minutes; 46 where nobody says. */ readonly dayMinutes?: number; readonly spaceId: number; readonly player: { readonly x: number; readonly y: number };
  readonly hands: readonly Farmhand[]; readonly placeables: Iterable<Hut>;
  readonly walkerOf: (npcId: bigint) => { readonly x: number; readonly y: number; readonly spaceId: number; readonly wanderDirection: string } | undefined;
}
export interface FarmhandActions {
  readonly work: (hutId: bigint, job: string, success: string) => void;
  readonly pay: (hutId: bigint, success: string) => void;
  readonly say: (message: string) => void;
}
/** The board hangs right of the door and the pay box left of it: whichever is nearer answers E. */
const BESIDE = 15 * FIXED_UNITS_PER_PIXEL;
export function farmhandInteractions(view: FarmhandView, actions: FarmhandActions): WorldInteraction<never>[] {
  const rules = farmhandRules(view.registry), offered: WorldInteraction<never>[] = [];
  if (rules === null) return [];
  const near = (x: number, y: number) => Math.hypot(x - view.player.x, y - view.player.y) <= ANIMAL_CARE_REACH_FIXED;
  const offer = (stableId: string, x: number, y: number, prompt: string, activate: () => void) => {
    if (near(x, y)) offered.push({ kind: 'farmhand', stableId, x, y, reachFixed: ANIMAL_CARE_REACH_FIXED, prompt: `[E] ${prompt}`, activate });
  };
  const byHut = new Map(view.hands.map((hand) => [hand.hutId, hand]));
  for (const row of view.placeables) {
    if (row.spaceId !== view.spaceId || row.carriedBy !== undefined) continue;
    const components = placeableObjectDefinition(view.registry, row)?.components, size = components?.placement?.footprint;
    if (components?.farming?.hut !== true || size === undefined) continue;
    const door = barnDoor(row, { width: size[0]!.length, height: size.length }), hand = byHut.get(row.id);
    // The world measures from the door, so what is offered beside it has to be in reach of the door as well.
    if (!near(door.x, door.y)) continue;
    if (hand === undefined) { offer(`hut:${row.id}`, door.x, door.y, 'Knock at the hut', () => actions.say(`Nobody lives here. A farm has work for ${rules.mostHands} hands.`)); continue; }
    const next = nextFarmhandJob(hand.job), wage = farmhandDayWage(rules), dayMinutes = view.dayMinutes ?? DAY_MINUTES, full = pursePaid(rules, hand.purse, dayMinutes) === null;
    // On a day of 46 minutes the box is counted in days. A longer day costs more than one press: then it says how long the work goes on.
    const long = dayMinutes > DAY_MINUTES, lasts = (purse: number) => long ? aboutRealTime(purse / rules.wagePerHour * DAY_MINUTES / 24) : `${paidDays(rules, purse)} days`;
    offer(`hut-work:${row.id}`, door.x + BESIDE, door.y, `New work: ${WORK[next]!}`, () => actions.work(row.id, next, next === 'rest' ? 'The farmhand rests' : `The farmhand will ${WORK[next]!}`));
    offer(`hut-pay:${row.id}`, door.x - BESIDE, door.y, full ? 'Look into the pay box' : long ? `Pay for ${lasts(wage)} of work: ${wage} bronze` : `Pay a day's wage: ${wage} bronze`, full ? () => actions.say(`The wage is paid for ${lasts(hand.purse)}${long ? ' of work' : ''}.`)
      : () => actions.pay(row.id, `The wage is paid for ${lasts(hand.purse + wage)}${long ? ' of work' : ''}`));
  }
  for (const hand of view.hands) {
    const npc = view.walkerOf(hand.npcId);
    if (npc === undefined || npc.spaceId !== view.spaceId || npc.wanderDirection === INSIDE_HUT) continue;
    offer(`hand:${hand.npcId}`, npc.x, npc.y, 'Ask the farmhand', () => actions.say(farmhandWords(view.registry, hand)));
  }
  return offered;
}
export { INSIDE_HUT };
