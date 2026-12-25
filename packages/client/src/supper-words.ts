import { dishLabel, type InnDish, type InnDrink, type InnServiceProjection } from '../../sim/src/living/inn-service.js';

/** What the board says about the supper of the inn, in the words of people. The world sends a report for its books, with the
 * numbers of receipts and terms of trade; here only what a guest wants to know is made of the same facts. */
const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'] as const;
const count = (n: number): string => NUMBERS[n] ?? String(n);
const start = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const many = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`;
const night = (now: InnServiceProjection): string => now.meal === undefined || now.meal === 'supper' ? 'tonight' : 'today';

const MISSED: Readonly<Record<string, string>> = { 'road closed': 'The way to the kitchen is blocked.', 'delivery interrupted and returned': 'It was on its way, but went back.', 'no carrier delivered before service': 'Nobody brought it in time.' };
/** What the guests eat when there is no fish for them. */
function instead({ pantry }: InnServiceProjection): string {
  const dish: InnDish | null = pantry.pantryLunch > 0 ? 'pantry_lunch' : pantry.stapleMeal > 0 ? 'turnip_staple' : null;
  return dish ? `Whoever gets no fish can have ${dishLabel(dish)}.` : 'There is nothing else to eat, so some guests go home hungry.';
}
function kept({ delivery: { cookedOnTime: cooked, carryoverTomorrow: later } }: InnServiceProjection, when: string): string {
  const rest = later === 0 ? '' : ` ${cooked === 0 ? later === 1 ? 'It is' : 'They are' : `${start(count(later))} ${later === 1 ? 'is' : 'are'}`} kept for tomorrow.`;
  return `${cooked === 0 ? `None could be cooked ${when}.` : `Only ${count(cooked)} could be cooked ${when}.`}${rest}`;
}

export function supperHeadline({ delivery, pantry }: InnServiceProjection): string {
  switch (delivery.status) {
    case 'late': return 'The fish came late'; case 'missed': return 'No fish came today'; case 'on_time': return 'The fish came in time';
    default: return pantry.fishCooking ? 'The fish is on the fire' : 'The kitchen waits for fish';
  }
}
export function supperLines(now: InnServiceProjection): string[] {
  const { delivery, pantry } = now, fish = many(delivery.deliveredQuantity, 'fish', 'fish'), who = start(delivery.carrierLabel ?? 'somebody');
  const yesterday = pantry.carryoverFromYesterday > 0 && delivery.status !== 'late' ? [`${start(count(pantry.carryoverFromYesterday))} fish ${pantry.carryoverFromYesterday === 1 ? 'is' : 'are'} left from yesterday.`] : [];
  switch (delivery.status) {
    case 'late': return [`${who} brought ${fish}, but too late. ${kept(now, night(now))}`, instead(now)];
    case 'missed': return [...(MISSED[delivery.reason ?? ''] ? [MISSED[delivery.reason!]!] : []), instead(now), ...yesterday];
    case 'on_time': return [`${who} brought ${fish}.`, ...yesterday];
    default: return [pantry.fishReady > 0 ? `${start(count(pantry.fishReady))} ${pantry.fishReady === 1 ? 'is' : 'are'} ready to eat.` : 'Nothing is ready to eat yet.', ...yesterday];
  }
}
export function dishNote(dish: InnDish | InnDrink, available: number, { delivery, pantry }: InnServiceProjection): string {
  if (dish === 'orchard_tea') return available > 0 ? `${many(available, 'cup')} left` : 'None left';
  if (dish === 'turnip_staple') return available > 0 ? `${many(available, 'bowl')} left` : 'None left';
  if (dish !== 'cooked_fish' || available > 0) return available > 0 ? `${available} left` : 'None left';
  return pantry.fishCooking ? 'On the fire' : delivery.status === 'late' && delivery.carryoverTomorrow > 0 ? 'Kept for tomorrow' : delivery.status === 'pending' ? 'Waits for fish' : 'None left';
}
/** What a guest paid and where the food came from, out of the line of the book of receipts. */
export function mealNote(receipt: string): string {
  const paid = /paid (\d+) bronze by ([^.]+)\.$/u.exec(receipt), hauled = /hauled by (.+?) for \d+ bronze/u.exec(receipt)?.[1];
  const from = hauled ? `The fish came with ${hauled}.` : /yesterday/u.test(receipt) ? 'The fish was from yesterday.' : /farm pantry/u.test(receipt) ? 'It came from the farm.' : /staple stock/u.test(receipt) ? 'It came from the garden.' : '';
  return [paid ? `${start(paid[2]!)} paid ${paid[1]} bronze.` : '', from].filter(Boolean).join(' ');
}
function cookSays(now: InnServiceProjection): string {
  const { delivery, pantry, counts } = now;
  switch (delivery.status) {
    case 'missed': return counts.turnedAway > 0 ? `No fish came, and I had to send ${many(counts.turnedAway, 'guest')} away. Please bring the fish for tomorrow early.` : 'No fish came, so we eat what the pantry has.';
    case 'late': return `The fish came when I was already cooking. ${kept(now, night(now))}`;
    case 'on_time': return delivery.carrierLabel === 'you' ? 'Thank you for the fish! Now everybody gets a good meal.' : 'The fish is here. Now everybody gets a good meal.';
    default: return pantry.fishCooking ? 'The fish is on the fire. It will not take long.' : `${pantry.fishReady > 0 ? `${start(count(pantry.fishReady))} ${pantry.fishReady === 1 ? 'is' : 'are'} ready, but` : 'Nothing is ready yet, and'} I still need fish from the ferry landing.`;
  }
}
function keeperSays({ counts, targetBookings }: InnServiceProjection): string {
  if (counts.dirty > 0) return `${start(count(counts.dirty))} ${counts.dirty === 1 ? 'place has' : 'places have'} to be cleared before we close.`;
  if (counts.turnedAway > 0) return 'Some guests went home hungry. Tomorrow we must do better.';
  return counts.mealsServed >= targetBookings ? 'Everybody has eaten and paid. That was a good meal.' : 'Welcome! Take any free seat.';
}
/** What the people of the inn say, the one who was asked first. */
export function supperVoices(now: InnServiceProjection, speaker?: string): { readonly name: string; readonly line: string }[] {
  const said: Readonly<Record<string, string>> = { 'npc:willow_cook': cookSays(now), 'npc:willow_innkeeper': keeperSays(now) }, last = now.recentReceipts.at(-1);
  const people = now.dialogue.flatMap(({ speakerId, speakerName }) => said[speakerId] ? [{ id: speakerId, name: speakerName, line: said[speakerId] }] : []);
  return [...people.sort((a, b) => Number(b.id === speaker) - Number(a.id === speaker)).map(({ name, line }) => ({ name, line })),
    ...(last ? [{ name: 'Last meal', line: `${dishLabel(last.dish)}. ${mealNote(last.explanation)}`.trim() }] : [])];
}
