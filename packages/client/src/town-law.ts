import { localDiscount } from '@orchard/sim/local-standing';
import { coinPurseFromBronze } from '@orchard/sim/commerce';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { drawAuthoredOverworldObject } from '@orchard/engine/overworld-art';
import { HOUSE_VISITS, SHELF_VISIT, paperPresent, ANYBODYS_BUYER, AUTHORITY_HZ, authorityDayIndex, authorityDayProgress, clockMinutesAtDayProgress, buyerGives, buyersFor, buyerTerms, CELL_DOOR, TOWER_SHELF, shelfLock, clearingCosts, dearerPermille, easingTicks, GOOD_NAME, goodPoint, heldKey, honestWorth, isTableFood, lockedGoods, lockTool, lockWear, nameToday, oneHelping, onWatch, openDeeds, PICK_WORN_OUT, pickFor, reachesGood, TABLE_REACH_FIXED, realDay, settlement, slipWear, TILE_SIZE_FIXED, TILE_SIZE_PIXELS as TILE, TENSION_IRON, townGood, townLawOf, townLock, wildChest,
  type ContentRegistry, type KnownDeed, type Settlement, type TownBuyer, type TownGood, type TownLawDefinition, type TownLock, type TownPick, type TownTrade, type Vec2Fixed } from '@orchard/sim';
import type { LoadedAsset, NpcQuestTalk } from '@orchard/ui';
import type { GameLockModel } from '@orchard/ui/game';
import type { TownLawView, TownLockView } from '@orchard/world-bindings/types';
import type { FailureWording } from './failure-wording.js';
import type { WorldInteraction } from './world-interactions.js';

/** The things of the town on this screen: where they stand, what can be done with them, and what guards and the buyer say. */
export type TownRecord = TownLawView;
export type TownLockRecord = TownLockView;
export interface TownView {
  readonly readsMark?: boolean;
  readonly registry: ContentRegistry; readonly spaceId: number; readonly tick: number; /** Of the game day. */ readonly hour: number; /** Real time. */ readonly micros: bigint;
  readonly purse: bigint; /** How many of a kind are in the bag and in the pouches in it. */ readonly carries: (kind: string) => number; /** What the own hand holds. */ readonly inHand: string; readonly itemName: (kind: string) => string;
}
export interface TownPerson { readonly id: bigint; readonly spaceId: number; readonly x: number; readonly y: number; readonly displayName: string; readonly wanderDirection?: string }
interface Calls {
  readonly standing?: () => readonly { holder: string; word: string }[];
  readonly own: () => TownRecord | undefined;
  readonly ask: (good: string) => void; readonly take: (good: string) => void; readonly letGo: () => void; readonly putBack: (good: string) => void;
  /** A piece from a table: eaten there, or taken along. */ readonly food: (good: string, eat: boolean) => void;
  readonly lock: () => TownLockRecord | undefined; readonly begin: (lock: string) => void; readonly pin: (heldMs: number) => void; readonly ease: () => void;
  readonly settle: (way: string) => void; readonly sell: (good: string) => void; readonly clear: (good: string) => void;
}
export interface TownHost {
  readonly calls: Calls; readonly tell: (words: string, tone: 'info' | 'success' | 'failure') => void; readonly sound: (name: 'taken' | 'seen' | 'set' | 'slip' | 'broken' | 'open') => void;
  readonly lockWindow: { readonly isOpen: boolean; open(model: GameLockModel, act: { readonly held: (ms: number) => void; readonly ease: () => void }): void; refresh(model: GameLockModel): void; close(): void };
  readonly suspend: () => void; /** Called only for being where they should not be: the sign at the top says that already. */ readonly signed?: () => boolean;
}

/** What the world answers when it will not. */
export const TOWN_FAILURES: FailureWording = [
  ['town_coat_full', 'Nothing more fits under your coat'], ['town_taken_today', 'You have had that today'], ['town_table_once', 'You have had your piece for today'], ['hunger_full', 'You are not hungry. Take it along for later'], ['town_stand_low', 'Go low first'], ['town_stand_still', 'Stand still'],
  ['town_look_first', 'Look at it first'], ['town_too_quick', 'Take your time'], ['town_held', 'A guard is speaking with you'], ['town_buyer_only_at_night', 'Nobody buys here by day'],
  ['town_cleared_today', 'One thing a day, not more'], ['town_not_carried', 'You do not have that'], ['mounted_action_forbidden', 'Get down first'],
  ['town_no_picks', 'You need a Tension Iron and a lock pick'], ['town_lock_open_today', 'It is empty. Tomorrow there may be something in it again'], ['town_no_keys', 'Keys are not for sale'], ['town_no_lock', 'You have let go of the lock'],
];

const kindOf = (good: TownGood): string => good.item.slice('item:'.length);
const spaceIdOf = (registry: ContentRegistry, good: Pick<TownGood, 'space'>): number | undefined => registry.spaces.get(good.space)?.spaceId;
const ownerOf = (view: Pick<TownView, 'registry'>, npc: `npc:${string}`): string => view.registry.npcs.get(npc)?.displayName ?? 'somebody';
const guardName = ({ registry }: Pick<TownView, 'registry'>, people: Iterable<TownPerson>, guard: bigint): string =>
  [...people].find(({ id }) => id === guard)?.displayName ?? [...registry.npcs.values()].find(({ runtimeId }) => runtimeId === String(guard))?.displayName ?? 'The guard';
const seconds = (due: bigint, tick: number): number => Math.max(0, Math.ceil((Number(due) - tick) / AUTHORITY_HZ));
const today = (record: TownRecord | undefined, id: string, day: number): boolean => record !== undefined && (record.carriedGoods.includes(id) || record.takenGoods.some((good, at) => good === id && record.takenDays[at] === day));
/** Everything under the coat, with what it is worth to an honest seller. */
function carried(law: TownLawDefinition, record: TownRecord, view: TownView): readonly { readonly good: TownGood; readonly name: string; readonly worth: number }[] {
  return record.carriedGoods.flatMap(id => { const good = townGood(law, id); return good === null ? [] : [{ good, name: view.itemName(kindOf(good)), worth: honestWorth(view.registry, good.item) }]; });
}
const listed = (names: readonly string[]): string => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)!}`;

/** What the guards know, as it stands on the own row. */
function known(record: TownRecord | undefined, micros: bigint): readonly (KnownDeed & { when: bigint })[] {
  return record === undefined ? [] : openDeeds(record.knownKinds.map((kind, at) => ({ kind, when: record.knownWhen[at] ?? 0n, what: record.knownWhat[at] ?? '', owedBronze: record.knownOwed[at] ?? 0, untilMicros: record.knownUntil[at] ?? 0n, waived: false })), micros);
}
/** So long, as one says it: half minutes in words. */
export function lasting(all: number): string {
  const minutes = Math.floor(all / 60), rest = all % 60, whole = minutes === 0 ? '' : `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  if (rest === 0) return minutes === 0 ? 'no time' : whole;
  if (rest === 30) return minutes === 0 ? 'half a minute' : `${minutes} and a half minutes`;
  return `${whole === '' ? '' : `${whole} and `}${rest} ${rest === 1 ? 'second' : 'seconds'}`;
}
function money(amount: number): string {
  const { gold, silver, bronze } = coinPurseFromBronze(BigInt(amount));
  return [gold && `${gold} gold`, silver && `${silver} silver`, bronze && `${bronze} bronze`].filter(Boolean).join(' ') || '0 bronze';
}
/** Calendar ticks are offset by one so that undated entries stay undated. */
function recorded(when: bigint): string {
  if (when === 0n) return '';
  const tick = when - 1n, minutes = clockMinutesAtDayProgress(authorityDayProgress(tick));
  return `Day ${authorityDayIndex(tick) + 1n}, ${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}   ·   `;
}
const otherWords: Record<string, readonly string[]> = {
  ran_away: ['ran from the watch', 'slipped away from a guard', 'gave a guard the slip'],
  broke_out: ['let yourself out of the cell', 'escaped from the watch house', 'broke out of the cell'],
  struck_guard: ['laid hands on a guard', 'struck one of the watch', 'raised a hand against a guard'],
};

/** The book and the spoken offer come from the same private list. A choice of words lasts for one arrest. */
export function guardModel(law: TownLawDefinition, record: TownRecord, view: TownView, guard: string) {
  const deeds = known(record, view.micros), purse = Number(view.purse);
  const pay = settlement(law, deeds, 'pay', purse), sit = settlement(law, deeds, 'sit', purse);
  const cost = ({ bronze, seconds: duration }: Settlement): string => [
    ...(bronze ? [money(bronze)] : []), ...(duration ? [`${lasting(duration)} in the cell`] : []),
  ].join(' and ') || 'Nothing';
  const rows = deeds.map((deed, index) => {
    const good = townGood(law, deed.what), lock = townLock(law, deed.what), crime = law.crimes[deed.kind];
    const area = view.registry.privateAreas.get(deed.what as `private_area:${string}`);
    const space = good?.space ?? lock?.space;
    const place = area?.name ?? (space ? view.registry.spaces.get(space)?.name : undefined) ?? law.name;
    const what = good ? view.itemName(kindOf(good)) : lock ? lock.name.toLowerCase() : place;
    const owner = good?.owner ?? lock?.owner, whose = owner ? ownerOf(view, owner) : '';
    const label = lock ? whose ? `${whose}’s ${what}` : `the ${what}` : what;
    const words = crime?.says ?? 'Broke the law';
    const action = (lock ? words.replace('the {what}', '{what}') : words).replace('{what}', label);
    const phrases = deed.kind === 'took_food' ? [`ate somebody’s ${what} in ${place}`, `helped yourself to the ${what} in ${place}`, `took the ${what} off a table in ${place}`]
      : good ? [`helped yourself to the ${what} in ${place}`, `took the ${what} from ${whose || place}`, `walked off with the ${what} from ${place}`]
      : lock ? deed.kind.startsWith('broke_') ? [`forced the lock at ${place}`, `broke into ${label}`, `broke the lock at ${place}`]
        : [`picked the lock at ${place}`, `opened ${label} without a key`, `had the lock of ${label} open`]
      : deed.kind === 'would_not_leave' ? [`would not leave ${place}`, `stayed in ${place} after being asked to go`, `refused to leave ${place}`]
      : otherWords[deed.kind] ?? [action.toLowerCase()];
    const variant = (Number(record.soughtDueTick % 3n) + index) % phrases.length;
    const phrase = lock && whose && variant === 0 ? phrases[1]! : phrases[variant]!;
    const returned = deed.owedBronze ? `Not given back, ${money(deed.owedBronze)} to make good.`
      : good ? record.carriedGoods.includes(good.id) ? 'To be returned.' : 'Returned.' : '';
    const entry = { heading: recorded(deed.when) + place, deed: action + '.', returned, price: `${money(crime?.bronze ?? 0)} or ${lasting(crime?.seconds ?? 0)}` };
    return { index, price: (crime?.bronze ?? 0) + deed.owedBronze, phrase, entry };
  });
  const worst = [...rows].sort((a, b) => b.price - a.price || b.index - a.index).slice(0, 3);
  const more = rows.length > worst.length;
  const body = [
    worst.length ? `You ${listed(worst.map(row => row.phrase))}.` : 'There is nothing left against your name.',
    more ? '[[page:watch-book|And the list just goes on.]]' : '',
    deeds.some(d => d.owedBronze) ? 'What is gone must be made good.' : '',
    record.carriedGoods.length ? 'What is under your coat goes back.' : '',
    'We settle it today. Say nothing and you sit. Run and it costs you more.',
  ].filter(Boolean).join(' ');
  const all = settlement(law, deeds, 'pay', Number.MAX_SAFE_INTEGER).bronze;
  const payNote = pay.bronze < all ? `Short of ${money(all)}. ${cost(pay)}` : cost(pay);
  const left = Math.max(0, Math.min(1, (Number(record.soughtDueTick) - view.tick) / (law.chase.chooseSeconds * AUTHORITY_HZ)));
  return { nodeId: `watch:${record.soughtDueTick}`, menu: [], time: { left, hurry: left <= .2 },
    page: { speaker: guard, body, answers: [
      { id: 'watch:pay', label: 'I will pay.', note: payNote, final: false },
      { id: 'watch:sit', label: 'I will sit it out.', note: cost(sit), final: false },
      ...more || rows.length < 2 ? [] : [{ id: 'watch:book', label: 'Show me the log.', note: undefined, final: false }],
    ], book: { entries: rows.map(({ entry }) => entry), total: `Total   ${money(all)} or ${cost(settlement(law, deeds, 'sit', Number.MAX_SAFE_INTEGER))}` } } };
}
const TRADES: Readonly<Record<TownTrade, string>> = { jewellery: 'jewellery and gold', arms: 'weapons and armour', learning: 'books and things of magic', household: 'good food, drink and cloth', curios: 'pictures and curious things' };
/** What was sold to this buyer today, at the full price. */
function soldTo(record: TownRecord | undefined, buyer: string, day: number): number { const at = record?.soldTo.indexOf(buyer) ?? -1; return at >= 0 && record!.soldDays[at] === day ? record!.soldBronze[at]! : 0; }
/** What somebody pays who does not ask where a thing is from. */
export function buyerModel(law: TownLawDefinition, record: TownRecord | undefined, view: TownView, buyer: string, { id: buyerId, trade }: Pick<TownBuyer, 'id' | 'trade'> = { id: ANYBODYS_BUYER, trade: null }) {
  const things = record === undefined ? [] : carried(law, record, view).filter(({ good }) => good.opens === undefined), name = nameToday({ ...GOOD_NAME, ...record }, view.micros), cleared = name.clearedToday >= law.buyer.clearedADay, trust = record?.trust ?? 0, sold = soldTo(record, buyerId, realDay(view.micros)), full = sold >= (buyerTerms(law, buyerId, trade ?? undefined, trust)?.fullBronzeADay ?? 0);
  return { title: buyer, words: things.length === 0 ? 'Nothing for me? Come back when you have something nice. I do not ask where it is from.' : full ? 'I have bought a lot tonight. I can only pay little now.' : trade === null ? 'Let me see. I do not ask where it is from.' : `Let me see. I pay well for ${TRADES[trade]}, and little for the rest.`,
    rows: things.map(({ good, name: thing, worth }) => { const terms = buyerTerms(law, buyerId, good.trade, trust), gives = terms === null ? 0 : buyerGives(terms, worth, sold), cost = clearingCosts(law, worth, good.id);
      return { id: good.id, itemKind: kindOf(good), name: thing, gives, cost, blocked: cleared ? 'You kept something today already.' : view.purse < BigInt(cost) ? 'Not enough bronze.' : '' };
    }),
    notice: things.length === 0 ? '' : cleared ? 'You kept something today already. One thing a day.' : 'What you keep goes into your bag and is honestly yours. One thing a day.' };
}

/** What a piece of food on a table says, and what one may do with it. */
export function foodTalk(law: TownLawDefinition, record: TownRecord | undefined, view: TownView, good: TownGood): NpcQuestTalk {
  const name = view.itemName(kindOf(good)), had = oneHelping(law, good).some(one => today(record, one.id, realDay(view.micros))), price = (law.crimes['took_food']?.bronze ?? 0) + honestWorth(view.registry, good.item);
  const body = good.owner !== undefined ? `This belongs to ${ownerOf(view, good.owner)}. If somebody sees you take it, it costs you ${money(price)}.`
    : had ? 'The table is laid for whoever is hungry, one piece a day for everybody. You have had yours. Tomorrow there is more.' : 'The table is laid for whoever is hungry. Help yourself, one piece a day for everybody.';
  return { nodeId: `food:${good.id}`, menu: [], page: { speaker: name, body, answers: [
    ...had ? [] : [{ id: 'food:eat', label: 'Eat it here.', final: false }, { id: 'food:take', label: 'Take it along.', final: false }],
    { id: 'food:leave', label: 'Leave it.', final: false },
  ] } };
}

type BuyerPage = 'hello' | 'sell' | 'clear';
function buyerTalk(model: ReturnType<typeof buyerModel>, page: BuyerPage): NpcQuestTalk {
  const { rows, words, title, notice } = model, empty = rows.length === 0, sell = page === 'sell';
  const none = empty ? 'Nothing to show' : undefined;
  const answers = [
    { id: 'buyer:sell', label: 'I have something to sell.', lacks: none, final: false },
    { id: 'buyer:clear', label: 'Can you make this mine?', lacks: none ?? (rows.every(row => row.blocked) ? rows[0]?.blocked : undefined), final: false },
    { id: 'buyer:bye', label: 'Goodbye.', final: false },
  ];
  const shop = page === 'hello' ? undefined : {
    tab: sell ? 'buy' as const : 'sell' as const,
    offers: { buy: 'Sell', sell: 'Keep', empty: words },
    rows: rows.map(row => ({ offerId: `good:${page}:${row.id}`, itemKind: row.itemKind, name: row.name,
      unitPrice: sell ? row.gives : row.cost, maximumQuantity: sell || !row.blocked ? 1 : 0, quantity: 0 })),
    notice: sell ? '' : notice,
  };
  return { nodeId: shop ? 'buyer:shop' : 'buyer:hello', menu: [], page: { speaker: title, body: words, answers, ...(shop ? { shop } : {}) } };
}

const pickOf = (law: TownLawDefinition, lock: TownLock, view: TownView): TownPick | null => pickFor(law, lock.lock, view.inHand, kind => view.carries(kind) > 0);
/** Which pick it is, how many one has, and how long this one still lasts. */
function pickWords(pick: TownPick, worn: number, view: TownView): string {
  const kind = lockTool(pick.item), count = view.carries(kind), left = (wear: number): number => Math.ceil((PICK_WORN_OUT - worn) / wear);
  const lasts = pick.slips > 0 ? left(slipWear(pick)) : pick.locks > 0 ? left(lockWear(pick)) : 0, of = pick.slips > 0 ? 'slip' : 'lock';
  return `${view.itemName(kind)}, ${count} with you${lasts === 0 ? '' : `. This one lasts ${lasts} more ${lasts === 1 ? of : `${of}s`}`}`;
}
/** The lock one works at, as its window shows it. */
export function lockModel(law: TownLawDefinition, record: TownRecord, work: TownLockRecord, view: TownView): GameLockModel | null {
  const lock = townLock(law, record.handGood); if (lock === null || work.lock !== lock.id || (record.handStage !== 'picking' && record.handStage !== 'easing')) return null;
  const pins = law.picking.kinds[lock.lock].pins, span = Math.max(1, Number(record.handDueTick - record.handSinceTick)), pick = pickOf(law, lock, view), easy = Math.round(easingTicks(law, lock.lock, pick ?? undefined) / AUTHORITY_HZ);
  const easing = record.handStage === 'easing' ? Math.max(0, Math.min(1, (view.tick - Number(record.handSinceTick)) / span)) : null;
  return { title: lock.owner === undefined ? lock.name : `${lock.name} of ${ownerOf(view, lock.owner)}`, metal: lock.lock, pins, pin: work.completed, riseMs: work.riseMs, from: work.bandFrom, to: work.bandTo, turn: `${work.completed}/${work.tries}`, easing, easySeconds: easy,
    hint: easing === null ? `Hold, and let go in the light band. ${work.oiled === lock.id && Number(work.oiledTick) > view.tick ? 'The oil keeps a slip quieter.' : 'A slip can be heard.'}` : 'Slowly now. Nothing slips.', picks: pick === null ? '' : `${pickWords(pick, work.slips, view)}. Slowly takes ${easy} s` };
}

export interface TownScene {
  readonly context: CanvasRenderingContext2D; readonly cameraX: number; readonly cameraY: number; readonly scale: number;
  readonly picture: (kind: string) => LoadedAsset | undefined; readonly enqueue: (x: number, footY: number, item: WorldDepthItem) => void;
  /** The middle of the own feet on the map. */ readonly own: { readonly x: number; readonly y: number } | null;
}

// The gate uses the iron bars in the room plan. Its posts stay in place when the middle opens.
function drawCellGate({ context, scale, cameraX, cameraY }: TownScene, door: TownLock, open: boolean): void {
  const left = Math.round((door.x - cameraX) * scale), foot = Math.round((door.y - cameraY) * scale);
  const box = (x: number, y: number, w: number, h: number, colour: string): void => {
    context.fillStyle = colour; context.fillRect(left + x * scale, foot + y * scale, w * scale, h * scale);
  };
  for (const post of [-18, 14]) {
    box(post, -40, 4, 41, '#10111e'); box(post + 1, -39, 2, 39, '#363a48'); box(post + 1, -39, 1, 36, '#7a8290');
    box(post + 1, -39, 2, 1, '#a9b0b6'); box(post, -4, 4, 1, '#20222f');
  }
  if (open) {
    // The leaf swings out to the left. Its rails recede two pixels for every pixel of depth.
    for (let bar = 0; bar <= 6; bar++) {
      const x = -17 - bar * 4, y = bar * 2;
      box(x, y - 38, 3, 38, '#10111e'); box(x + 1, y - 37, 1, 36, '#7a8290');
      box(x + 1, y - 37, 1, 2, '#dfe2de');
    }
    for (const rail of [-35, -21, -5]) for (let step = 0; step <= 12; step++) {
      const x = -17 - step * 2, y = rail + step;
      box(x, y, 2, 4, '#10111e'); box(x, y + 1, 2, 1, '#a9b0b6'); box(x, y + 2, 2, 1, '#535968');
    }
    for (const y of [-34, -5]) { box(-19, y, 5, 3, '#20222f'); box(-18, y, 3, 1, '#a9b0b6'); }
  }
  const latch = open ? -42 : 9, y = open ? -12 : -24;
  box(latch, y, 6, 9, '#10111e'); box(latch + 1, y + 1, 4, 7, '#b06f28');
  box(latch + 1, y + 1, 4, 1, '#edc463'); box(latch + 1, y + 2, 1, 5, '#d49a3c');
  box(latch + 2, y + 3, 2, 2, '#2a1420'); box(latch + 3, y + 5, 1, 2, '#2a1420');
}

/** The picture of food is made for the bag. On a table it is as large as a plate. */
const FOOD_ON_TABLE = .6;

export class TownLawClient {
  private before: { readonly stage: string; readonly good: string; readonly due: bigint; readonly carried: number; readonly sought: string } | undefined;
  private arrival = 0n;
  private open: 'guard' | 'buyer' | 'notice' | 'shelf' | 'food' | null = null;
  /** The piece of food the window is about. It has no face, so its picture stands there. */
  private meal: TownGood | null = null;
  get thing(): string | null { return this.open === 'food' && this.meal !== null ? kindOf(this.meal) : null; }
  talk: { readonly npcId: bigint; readonly talk: NpcQuestTalk } | null = null;
  private buyerPage: BuyerPage = 'hello';
  private afterHours = false;
  private goods: ReturnType<typeof buyerModel> | null = null;
  private showBuyer(law: TownLawDefinition, record: TownRecord | undefined, view: TownView, buyer: TownPerson, buys: TownBuyer): void {
    if (this.afterHours) {
      this.goods = null;
      this.talk = { npcId: buyer.id, talk: { nodeId: 'buyer:closed', menu: [], page: {
        speaker: buyer.displayName, body: `Not now. I am here for business from ${buys.fromHour}:00 until ${buys.untilHour}:00.`,
        answers: [{ id: 'buyer:bye', label: 'Goodbye.', final: false }],
      } } };
      return;
    }
    this.goods = buyerModel(law, record, view, buyer.displayName, buys);
    this.talk = { npcId: buyer.id, talk: buyerTalk(this.goods, this.buyerPage) };
  }
  answer(id: string): boolean {
    if (this.talk === null) return false;
    if (this.open === 'shelf') return this.dismiss();
    if (this.open === 'notice') { this.closeWindow(); return true; }
    if (this.open === 'food') {
      const { meal } = this; this.closeWindow();
      if (meal !== null && (id === 'food:eat' || id === 'food:take')) this.host.calls.food(meal.id, id === 'food:eat');
      return true;
    }
    if (this.open === 'buyer') {
      if (id === 'buyer:bye') this.closeWindow();
      else if (id === 'back') this.buyerPage = 'hello';
      else if (id === 'shop:buy' || id === 'shop:sell') this.buyerPage = id === 'shop:buy' ? 'sell' : 'clear';
      else if (id === 'buyer:sell' || id === 'buyer:clear') this.buyerPage = id === 'buyer:sell' ? 'sell' : 'clear';
      else {
        const row = this.goods?.rows.find(row => id === `good:${this.buyerPage}:${row.id}`);
        if (row && this.buyerPage === 'sell') this.host.calls.sell(row.id);
        if (row && this.buyerPage === 'clear' && !row.blocked) this.host.calls.clear(row.id);
      }
      return true;
    }
    if (id === 'watch:sit' || id === 'watch:pay') this.host.calls.settle(id.slice(6));
    return true;
  }
  dismiss(): boolean {
    if (this.talk === null) return false;
    if (this.open === 'shelf') this.host.calls.letGo();
    this.shut = this.open === 'guard'; this.closeWindow();
    return true;
  }
  private with: TownBuyer | undefined;
  /** The guard was told to wait: the window does not come back by itself. */ private shut = false;
  constructor(private readonly host: TownHost) {}
  get modal(): boolean { return this.host.lockWindow.isOpen; }
  clear(): void { this.before = undefined; this.arrival = 0n; this.shut = false; this.closeWindow(); }
  closeWindow(): void { this.talk = null; this.open = null; this.meal = null; this.goods = null; this.host.lockWindow.close(); }
  /** What this shop asks more of the player now, in thousandths. */
  dearer(view: Pick<TownView, 'registry' | 'micros'>, npcId: bigint): number {
    const record = this.host.calls.own();
    const npc = [...view.registry.npcs.values()].find(({ runtimeId }) => runtimeId === String(npcId));
    return npc === undefined ? 0 : dearerPermille(townLawOf(view.registry), record ?? null, view.micros) - localDiscount(view.registry, npc.id, this.host.calls.standing?.() ?? []);
  }

  interactions(view: TownView, player: { readonly position: Vec2Fixed; readonly low: boolean }, people: Iterable<TownPerson>): WorldInteraction<never>[] {
    const law = townLawOf(view.registry); if (law === null) return [];
    const { calls } = this.host, record = calls.own(), found: WorldInteraction<never>[] = [], day = realDay(view.micros);
    const near = (person: TownPerson | undefined): person is TownPerson => person !== undefined && person.spaceId === view.spaceId && Math.hypot(person.x - player.position.x, person.y - player.position.y) <= 3 * TILE_SIZE_FIXED;
    const all = [...people], offer = (person: TownPerson, prompt: string, activate: () => void, exclusive = false): void => { found.push({ kind: 'town_person', stableId: `town_person:${person.id}`, x: person.x, y: person.y, reachFixed: 3 * TILE_SIZE_FIXED, priority: 0, exclusive, prompt, activate }); };
    // Their question comes before everything else, also before what the guard would say to anybody.
    if (record?.soughtStage === 'held') { const guard = all.find(({ id }) => id === record.guard); if (near(guard)) offer(guard, `[E] Answer ${guard.displayName}`, () => { this.shut = false; this.showGuard(view, all); }, true); return found; }
    for (const buys of buyersFor(law, record?.trust ?? 0)) {
      const buyer = this.personOf(view, buys, all), open = onWatch(view.hour, buys);
      // Somebody with a trade by day is only that outside their hours. The one on the quay says when to come back, unless they are asleep.
      if (!near(buyer) || (!open && (buys.id !== ANYBODYS_BUYER || buyer.wanderDirection === 'sleep'))) continue;
      offer(buyer, `[E] ${buys.id === ANYBODYS_BUYER ? 'Talk to' : 'Show something to'} ${buyer.displayName}`, () => {
        this.afterHours = !open;
        this.open = 'buyer'; this.with = buys; this.buyerPage = 'hello'; this.host.suspend();
        this.showBuyer(law, record, view, buyer, buys);
      });
    }
    // Only somebody who walks low is offered this at all: nobody takes a thing who only wanted to look or to talk. A chest in the wild belongs to nobody.
    const door = record?.soughtStage === 'sitting' && !record.cellOpen ? townLock(law, CELL_DOOR) : null;
    const atShelf = spaceIdOf(view.registry, TOWER_SHELF) === view.spaceId;
    const locks: readonly TownLock[] = door ? [door] : atShelf && (!record || !shelfLock(record.handGood) || ['studying', 'covered'].includes(record.handStage)) ? [...law.locked, TOWER_SHELF] : law.locked;
    for (const lock of locks) {
      if ((!player.low && !wildChest(lock)) || spaceIdOf(view.registry, lock) !== view.spaceId || !reachesGood(player.position, lock) || today(record, lock.id, day)) continue;
      const named = lock.name.toLowerCase(), key = heldKey(law, lock.id, record?.carriedGoods ?? []), ownKey = lock.key !== undefined && view.carries(lockTool(lock.key)) > 0, ready = view.carries(TENSION_IRON) > 0 && pickOf(law, lock, view) !== null;
      const work = calls.lock(), oils = law.picking.oil !== undefined && !ownKey && key === null && view.inHand === lockTool(law.picking.oil.item) && !(work?.oiled === lock.id && Number(work.oiledTick) > view.tick);
      // Whoever has nothing to open it with only learns that it is locked.
      found.push({ kind: 'town_lock', stableId: `town_lock:${lock.id}`, ...goodPoint(lock), prompt: lock.id === TOWER_SHELF.id && view.readsMark
        ? `[E] ${oils ? 'Oil' : ready ? 'Pick' : 'Try'} the shelf lock. ${record?.handStage === 'covered' ? 'The mark is covered.' : 'Stay low and still to cover the mark.'}`
        : `[E] ${key !== null ? `Open the ${named} with the keys` : ownKey ? `Open the ${named} with its key` : oils ? `Oil the lock of the ${named}` : ready ? lock.owner === undefined ? `Pick the lock of the ${named}` : `Pick the lock. It belongs to ${ownerOf(view, lock.owner)}` : `Try the ${named}`}`,
        activate: () => { if (key !== null || ownKey || oils || ready) calls.begin(lock.id); else this.host.tell(`It is locked, with ${lock.lock === 'iron' ? 'an iron' : `a ${lock.lock}`} lock.`, 'info'); } });
    }
    for (const good of law.goods) {
      if (!isTableFood(view.registry, good) || spaceIdOf(view.registry, good) !== view.spaceId || !reachesGood(player.position, good, TABLE_REACH_FIXED) || today(record, good.id, day)) continue;
      found.push({ kind: 'town_food', stableId: `town_food:${good.id}`, ...goodPoint(good), prompt: `[E] ${view.itemName(kindOf(good))}`, activate: () => {
        this.closeWindow(); this.host.suspend(); this.open = 'food'; this.meal = good; this.talk = { npcId: 0n, talk: foodTalk(law, calls.own(), view, good) };
      } });
    }
    if (!player.low) return found;
    for (const good of law.goods) {
      if (isTableFood(view.registry, good) || good.owner === undefined) continue;
      if (spaceIdOf(view.registry, good) !== view.spaceId || !reachesGood(player.position, good) || (good.inside !== undefined && record?.carriedGoods.includes(good.id) !== true)) continue;
      const name = view.itemName(kindOf(good)), at = { kind: 'town_good', stableId: `town_good:${good.id}`, ...goodPoint(good) }, does = (prompt: string, activate: () => void): void => { found.push({ ...at, prompt: `[E] ${prompt}`, activate }); };
      if (record?.carriedGoods.includes(good.id) === true) does(`Put the ${name} back`, () => calls.putBack(good.id));
      else if (!paperPresent(good.id, day) || today(record, good.id, day)) continue;
      else if (record?.handGood === good.id && record.handStage === 'asked') does(`Take the ${name}. It belongs to ${ownerOf(view, good.owner)}`, () => calls.take(good.id));
      else if (record?.handGood === good.id && record.handStage === 'taking') does('Let go', () => calls.letGo());
      else does(`Look at the ${name}`, () => calls.ask(good.id));
    }
    return found;
  }

  private personOf(view: TownView, buyer: TownBuyer, people: Iterable<TownPerson>): TownPerson | undefined { const id = view.registry.npcs.get(buyer.npc)?.runtimeId; return [...people].find(person => String(person.id) === id); }
  private showGuard(view: TownView, people: Iterable<TownPerson>): void {
    const law = townLawOf(view.registry), record = this.host.calls.own(); if (law === null || record === undefined) return;
    this.open = 'guard'; this.host.suspend();
    this.talk = { npcId: record.guard, talk: guardModel(law, record, view, guardName(view, people, record.guard)) };
  }
  private tellAtDoor(view: TownView, people: Iterable<TownPerson>, npcId: bigint, where: 'cell' | 'outside' | 'release'): void {
    if (!npcId) return;
    if (where === 'outside' && view.registry.npcs.get(TOWER_SHELF.owner)?.runtimeId === String(npcId)) return;
    const visit = [...HOUSE_VISITS].find(([id]) => view.registry.privateAreas.get(id as `private_area:${string}`)?.belongs
      .some(host => view.registry.npcs.get(host)?.runtimeId === String(npcId)))?.[1];
    const body = where === 'outside' && visit ? visit.farewell
      : where === 'cell' ? 'Here is your cell. When your time is up, the door will open.'
      : where === 'outside' ? 'Here we are. Stay outside until you are welcome again.'
      : 'Your time is up. You are free to go.';
    this.closeWindow(); this.host.suspend(); this.open = 'notice';
    this.talk = { npcId, talk: { nodeId: `watch:${where}`, menu: [], page: { speaker: guardName(view, people, npcId), body,
      answers: [{ id: 'watch:done', label: where === 'release' ? 'Goodbye.' : 'I understand.', final: false }] } } };
  }
  /** Everything that follows from the own row of the town, once a picture. */
  update(view: TownView, people: Iterable<TownPerson>, player: Vec2Fixed | null): void {
    const { host } = this, law = townLawOf(view.registry), record = host.calls.own(), now = { stage: record?.handStage ?? '', good: record?.handGood ?? '', due: record?.handDueTick ?? 0n, carried: record?.carriedGoods.length ?? 0, sought: record?.soughtStage ?? '' }, { before } = this;
    this.before = now;
    if (law === null) { if (this.open !== null) this.closeWindow(); return; }
    if (before !== undefined) {
      const chest = townLock(law, before.good);
      if (record !== undefined && wildChest(chest) && now.stage === '' && (before.stage === 'picking' || before.stage === 'easing') && today(record, before.good, realDay(view.micros))) { host.sound('open'); host.tell(`The ${chest!.name.toLowerCase()} is open. What was in it lies at your feet`, 'success'); }
      if (now.stage === 'warned' && before.stage !== 'warned') { host.sound('seen'); host.tell('You were seen. This time it is only a word. Next time they call a guard.', 'failure'); }
      if (now.carried > before.carried && record !== undefined && townLock(law, before.good) !== null) { host.sound('open'); const names = lockedGoods(law, before.good).filter(({ id }) => record.carriedGoods.includes(id)).map(good => view.itemName(kindOf(good))); host.tell(`Open. Under your coat: ${listed(names)}. ${now.carried} of ${law.taking.mostCarried}`, 'success'); }
      else if (now.carried > before.carried && record !== undefined) { const good = townGood(law, before.good); host.sound('taken'); host.tell(`${good === null ? 'It' : view.itemName(kindOf(good))} is under your coat. ${now.carried} of ${law.taking.mostCarried}`, 'success'); }
      if (now.sought === 'sought' && before.sought === '') { host.sound('seen'); if (host.signed?.() !== true) host.tell('They called a guard. Leave, hide, or wait and speak with them.', 'failure'); }
      if (before.sought === 'sitting' && now.sought === '') {
        if (known(record, view.micros).length > 0) host.tell('You got out. The watch still remembers.', 'info');
        else this.tellAtDoor(view, people, record?.ledBy ?? 0n, 'release');
      }
      if (before.sought === 'sought' && now.sought === '' && known(record, view.micros).length > 0) host.tell('They lost you. The guards know your face for a while.', 'info');
      else if (before.sought === 'sought' && now.sought === '' && now.carried < before.carried) host.tell('What was under your coat goes back. This time it is only a word.', 'info');
    }
    if (record?.ledAtMicros && this.arrival !== record.ledAtMicros && view.micros >= record.ledAtMicros + 4_000_000n) {
      this.arrival = record.ledAtMicros;
      if (view.micros < this.arrival + 10_000_000n && (record.ledToCell ? now.sought === 'sitting' : now.sought === '')) {
        this.tellAtDoor(view, people, record.ledBy, record.ledToCell ? 'cell' : 'outside');
      }
    }
    this.showLock(law, record, view);
    const visit = shelfLock(now.good) && (now.stage === 'reading' || now.stage === 'speaking') && spaceIdOf(view.registry, TOWER_SHELF) === view.spaceId;
    if (!visit && this.open === 'shelf') this.closeWindow();
    if (visit && before?.stage !== now.stage) {
      this.closeWindow(); host.suspend(); this.open = 'shelf';
      const npcId = BigInt(view.registry.npcs.get(TOWER_SHELF.owner)!.runtimeId);
      this.talk = { npcId, talk: { nodeId: `shelf:${now.due}`, menu: [], page: now.stage === 'reading' ? {
        letter: true, speaker: 'A note to the morning watch', answers: [],
        body: 'Please turn the jars a quarter turn each morning. The blue one likes the window. Keep the green one well away from the tea. If the empty one starts humming, hum back. It generally stops.',
      } : {
        speaker: guardName(view, people, npcId), body: SHELF_VISIT.farewell,
        answers: [{ id: 'shelf:done', label: 'I understand.', final: false }],
      } } };
    }
    if (this.open === 'shelf' && this.talk && now.stage === 'speaking' && record) {
      const left = Math.max(0, Math.min(1, (Number(now.due) - view.tick) / Number(now.due - record.handSinceTick)));
      this.talk = { ...this.talk, talk: { ...this.talk.talk, time: { left, hurry: left < .2 } } };
    }
    // Whoever steps away from the table has left it alone.
    if (this.open === 'food' && this.meal !== null && (player === null || spaceIdOf(view.registry, this.meal) !== view.spaceId || !reachesGood(player, this.meal, TABLE_REACH_FIXED))) this.closeWindow();
    if (now.sought !== 'held') { this.shut = false; if (this.open === 'guard') this.closeWindow(); }
    else if (this.open !== 'guard' && !this.shut) { this.closeWindow(); this.showGuard(view, people); }
    // Shut by hand: from now on the player opens it again by speaking with the guard.
    if (this.open === 'guard' && record !== undefined) this.talk = { npcId: record.guard, talk: guardModel(law, record, view, guardName(view, people, record.guard)) };
    if (this.open === 'buyer') {
      const buys = this.with, buyer = buys === undefined ? undefined : this.personOf(view, buys, people);
      if (buys === undefined || buyer === undefined || player === null || buyer.spaceId !== view.spaceId || this.afterHours === onWatch(view.hour, buys) || Math.hypot(buyer.x - player.x, buyer.y - player.y) > 3 * TILE_SIZE_FIXED) this.closeWindow(); else this.showBuyer(law, record, view, buyer, buys);
    }
  }
  private turn: { readonly pin: number; readonly tries: number; readonly slips: number; readonly lock: string } | undefined;
  private leaving = '';
  private showLock(law: TownLawDefinition, record: TownRecord | undefined, view: TownView): void {
    const { host } = this, work = host.calls.lock(), model = record === undefined || work === undefined ? null : lockModel(law, record, work, view), last = this.turn;
    this.turn = work === undefined ? undefined : { pin: work.completed, tries: work.tries, slips: work.slips, lock: work.lock };
    if (last !== undefined && work !== undefined && last.lock !== '') { if (work.completed > last.pin) host.sound('set'); else if (work.tries !== last.tries) { const broke = work.slips < last.slips; host.sound(broke ? 'broken' : 'slip'); if (broke) host.tell(work.lock === '' ? 'Your last pick broke' : 'The pick broke', 'failure'); } }
    if (model === null) { host.lockWindow.close(); this.shownLock = this.leaving = ''; return; }
    const key = `${record!.handGood}/${record!.handSinceTick}`;
    if (host.lockWindow.isOpen) { this.shownLock = key; host.lockWindow.refresh(model); return; }
    // Shut by hand: the hands let go of the lock as well.
    if (this.leaving === key) return;
    if (this.shownLock === key) { this.leaving = key; host.calls.letGo(); return; }
    this.shownLock = key; host.suspend(); host.lockWindow.open(model, { held: ms => host.calls.pin(ms), ease: () => host.calls.ease() });
  }
  private shownLock = '';
  /** The line that says how long one still sits. */
  sitting(view: Pick<TownView, 'tick' | 'micros'>, action: string | null = null): string | null {
    const record = this.host.calls.own();
    if (record?.soughtStage !== 'sitting') return null;
    if (record.cellOpen) return 'The gate is open.';
    if (record.releaseMicros === 0n) return `Watch room. ${seconds(record.soughtDueTick, view.tick)} seconds left`;
    const left = Math.max(0, Math.ceil(Number(record.releaseMicros - view.micros) / 1_000_000));
    if (action) return `${action} · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left`;
    return `In the cell. ${lasting(left)} left`;
  }

  cellDoor(view: TownView): TownLock | null {
    const law = townLawOf(view.registry), door = law && townLock(law, CELL_DOOR);
    return door && spaceIdOf(view.registry, door) === view.spaceId ? door : null;
  }
  enqueue(view: TownView, scene: TownScene): void {
    const law = townLawOf(view.registry); if (law === null) return;
    const record = this.host.calls.own(), day = realDay(view.micros);
    if (record?.soughtStage === 'sitting') {
      const door = this.cellDoor(view);
      if (door) scene.enqueue(door.x, door.y, { footY: door.y + .5, tie: CELL_DOOR, draw: () => drawCellGate(scene, door, record.cellOpen) });
    }
    for (const good of law.goods) {
      if (!paperPresent(good.id, day) || good.inside !== undefined || spaceIdOf(view.registry, good) !== view.spaceId || today(record, good.id, day)) continue;
      const art = scene.picture(kindOf(good)); if (art === undefined) continue;
      // Right after the furniture it stands on.
      const { x, y, up } = good, foot = y + .5;
      scene.enqueue(x, foot, { footY: foot, tie: `town_good:${good.id}`, draw: () => {
        const size = isTableFood(view.registry, good) ? FOOD_ON_TABLE : 1, { context, scale } = scene;
        const left = Math.round((x - scene.cameraX) * scale), down = Math.round((y - up - scene.cameraY) * scale);
        context.save(); context.translate(left, down); context.scale(size, size);
        drawAuthoredOverworldObject(context, art, 'base', 0, 0, 0, 0, 0, scale); context.restore();
      } });
    }
    // A chest in the wild is shut again for each player on the next day.
    for (const lock of law.locked) {
      if (!wildChest(lock) || spaceIdOf(view.registry, lock) !== view.spaceId) continue;
      const art = scene.picture(`wild_chest_${lock.lock}_${today(record, lock.id, day) ? 'open' : 'shut'}`); if (art === undefined) continue;
      scene.enqueue(lock.x, lock.y, { footY: lock.y, tie: `town_lock:${lock.id}`, draw: () => drawAuthoredOverworldObject(scene.context, art, 'base', 0, lock.x, lock.y, scene.cameraX, scene.cameraY, scene.scale) });
    }
    // How far the hands are, over the own head.
    const { own } = scene; if (own === null || record?.handStage !== 'taking') return;
    const span = Number(record.handDueTick - record.handSinceTick), done = Math.max(0, Math.min(1, (view.tick - Number(record.handSinceTick)) / Math.max(1, span)));
    scene.enqueue(own.x, own.y + TILE * 3, { footY: own.y + TILE * 3, tie: 'town_hand', draw: () => {
      const { context, scale } = scene, left = Math.round((own.x - 10 - scene.cameraX) * scale), top = Math.round((own.y - 34 - scene.cameraY) * scale), bar = (inset: number, width: number, height: number, ink: string): void => { context.fillStyle = ink; context.fillRect(left + inset * scale, top + inset * scale, width * scale, height * scale); };
      bar(0, 20, 4, '#241a1e'); bar(1, 18, 2, '#5a4a45'); bar(1, Math.round(18 * done), 2, '#e8b75a');
    } });
  }
}
