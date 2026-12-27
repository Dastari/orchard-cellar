import { SenderError, t, table } from 'spacetimedb/server';
import { itemContainerContentResolver, quickMoveItemStack, VINTNER, type ContainerSnapshot, type ContentRegistry } from '@orchard/sim';
import { farmStars, goodsStars, labelStars, readLabel } from '@orchard/sim/stars';
import { blendWines, wineAge, youngWine, type Bottle } from '@orchard/sim/vintner';
import { accountOf } from './account-characters.js';
import type { WorldReducerContext as Context } from './index.js';

// Only the current question and answers go through own_quest_talk. The bottles set aside while
// choosing stay in the bag and are checked against the original stack again before the pour.
export const vintner = table({ name: 'vintner' }, {
  identity: t.identity().primaryKey(), tried: t.array(t.string()), body: t.string(),
  answers: t.array(t.object('WineAnswer', { id: t.string(), label: t.string() })),
  selected: t.array(t.object('WineSelection', { slot: t.string(), itemKind: t.string(), label: t.option(t.string()) })),
});
export const fair_entry = table({ name: 'fair_entry' }, {
  account: t.identity().primaryKey(), week: t.u32(), bottle: t.string(), stars: t.u8(), fruit: t.u8(), blend: t.bool(),
});
export const fair_shelf = table({ name: 'fair_shelf' }, {
  week: t.u32().primaryKey(), account: t.identity(), bottle: t.string(), label: t.string(), stars: t.u8(), fruit: t.u8(), blend: t.bool(), claimed: t.bool(), verdict: t.string(),
});

export const WINE_MENU = 'wine:menu';
const back = { id: WINE_MENU, label: 'Back to the table.' };
const exit = { id: 'wine:leave', label: 'That’s all for now.' };
type Glass = { slot: string; itemKind: string; label: string | undefined };
type Answer = { id: string; label: string };
type Judgement = { stars: number; fruit: number; blend: boolean };

const hour = 3_600_000_000n;
const weekLength = 168n * hour;
const firstJudging = 57n * hour; // Saturday at 09:00 UTC.
export function fairWeek(micros: bigint): number {
  return Number((micros - firstJudging) / weekLength);
}

export function judgingTime(micros: bigint): string {
  const remaining = firstJudging + BigInt(fairWeek(micros) + 1) * weekLength - micros;
  const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  const hours = Number(remaining) / Number(hour);
  if (hours < 0.25) return 'in a few minutes';
  if (hours < 0.75) return 'in about half an hour';
  if (hours < 1.5) return 'in about an hour';
  if (hours < 12.5) return `in about ${words[Math.round(hours)]} hours`;
  if (hours < 18) return 'in about half a day';
  if (hours < 36) return 'in about a day';
  return `in about ${words[Math.round(hours / 24)]} days`;
}

export function judge(left: Judgement, right: Judgement): number {
  return left.stars - right.stars || left.fruit - right.fruit || Number(left.blend) - Number(right.blend);
}
export function reason(best: Judgement, next: Judgement): string {
  if (best.stars !== next.stars) return 'The fuller wine won on stars.';
  if (best.fruit !== next.fruit) return 'The stars were even. The better fruit carried it.';
  if (best.blend !== next.blend) return 'Even on stars and fruit. Bringing two tastes together won it.';
  return 'Nothing between them. The first bottle on the table took the ribbon.';
}

function describe(registry: ContentRegistry, wine: Bottle): string {
  const { maker, year, blend } = readLabel(wine.label);
  const name = (kind: string) => registry.items.get(`item:${kind}`)?.displayName;
  const stars = goodsStars(registry, wine.itemKind, wine.label);
  const bottle = [name(wine.itemKind), ...(blend?.map(name) ?? [])].join(' + ');
  return [bottle, stars === 1 ? '1 star' : `${stars} stars`, maker, year && `Year ${year}`].filter(Boolean).join(', ');
}

function spokenWine(registry: ContentRegistry, wine: Bottle): string {
  const { blend } = readLabel(wine.label);
  const name = (kind: string) => registry.items.get(`item:${kind}`)!.displayName;
  if (!blend) return name(wine.itemKind);
  const fruits = [youngWine(registry, wine)!, ...blend].map(kind => name(kind).replace(/ Wine$/u, ''));
  const last = fruits.pop();
  return `blend of ${fruits.join(', ')} and ${last}`;
}

export function taste(registry: ContentRegistry, wine: Bottle, tried: readonly string[]): string {
  const age = wineAge(registry, wine), fruit = labelStars(wine.label), young = youngWine(registry, wine)!;
  const vine = young.endsWith('grape_wine');
  const season = farmStars(registry)?.loves.find(row => row.item === `item:${young.slice(0, -5)}`)?.season;
  const first = age === 1 ? 'Still sharp on the tongue. Give the next one another turn in the cask.'
    : age === 2 ? 'The cask has softened it. One more turn will round it out.'
    : 'A long, soft finish. The cask has done all it can.';
  const tips = [first];
  if (!tried.length) {
    tips.push(age < 3 ? 'Try another fruit beside it next time.' : 'Next time, start with the best fruit you can grow.');
  } else {
    tips.push(fruit >= 4 ? 'Rich fruit comes through at the end.' : 'The fruit fades early. Feed the roots and prune in the quiet season.');
    if (tried.length >= 2 && season) tips.push(`Pick in ${season}${vine ? ' and plant on a slope' : ''}.`);
    if (tried.length >= 3 && vine && young !== 'grape_wine') tips.push('Tread the finest grapes by foot. The press loses a little.');
    if (readLabel(wine.label).blend) tips.push('The first two fruits linger. Match them with a third of the same quality.');
    else if (age === 3 && tried.length < 2) tips.push('Try two young wines together next time.');
  }
  return tips.join(' ');
}

export function wineHost(registry: ContentRegistry, npcId: bigint, spaceId: number): string | undefined {
  const atInn = registry.spaces.get('space:willow_inn')?.spaceId === spaceId;
  // The councillor takes early entries too. At the inn two other neighbours can mind the
  // glasses while visiting. Leave the innkeepers and everybody in a quest to their usual work.
  for (const id of ['npc:willow_councillor', 'npc:willow_midwife', 'npc:willow_rope_maker']) {
    const host = registry.npcs.get(id);
    if (host && BigInt(host.runtimeId) === npcId && (atInn || id === 'npc:willow_councillor')) return host.displayName;
  }
  return undefined;
}

export function winePage(ctx: Context, speaker: string) {
  const row = ctx.db.vintner.identity.find(ctx.sender);
  if (!row) return undefined;
  return { speaker, body: row.body, answers: row.answers.map(answer => ({
    ...answer, tone: undefined, lacks: undefined, final: false,
  })) };
}

// Plan the whole exchange before writing a cell. Finishing a stack can itself free the slot.
export function pourIntoBag(registry: ContentRegistry, bag: Readonly<Record<string, ContainerSnapshot>>, glasses: readonly Glass[], blend: Bottle) {
  if (!blend.label) return null;
  const next = { ...bag };
  for (const glass of glasses) {
    const [id, index] = glass.slot.split(':');
    if (id !== 'hotbar' && id !== 'backpack') return null;
    const container = next[id];
    const stack = container?.slots[Number(index)];
    if (!container || !stack || stack.itemKind !== glass.itemKind || stack.label !== glass.label) return null;
    const slots = [...container.slots];
    slots[Number(index)] = stack.quantity === 1 ? null : { ...stack, quantity: stack.quantity - 1 };
    next[id] = { ...container, slots };
  }
  const moved = quickMoveItemStack({
    ...next, blend: { id: 'blend', capacity: 1, slots: [{ itemKind: blend.itemKind, label: blend.label, quantity: 1 }] },
  }, { fromContainer: 'blend', fromIndex: 0, toContainers: ['hotbar', 'backpack'] }, itemContainerContentResolver(registry));
  if (!moved.ok || moved.containers.blend!.slots[0]) return null;
  return { ...bag, hotbar: moved.containers.hotbar!, backpack: moved.containers.backpack! };
}

interface Services {
  wines: () => Glass[];
  take: (bottle: Glass) => void;
  pour: (glasses: readonly Glass[], blend: Bottle) => boolean;
  award: (amount: bigint) => void;
  year: number;
  maker: string;
}

export function chooseWine(ctx: Context, registry: ContentRegistry, node: string, menu: string, choice: string, service: Services): string {
  const identity = ctx.sender, account = accountOf(identity), before = ctx.db.vintner.identity.find(identity);
  if (node === menu ? choice !== WINE_MENU : !node.startsWith('wine:') || !before?.answers.some(answer => answer.id === choice)) {
    throw new SenderError('dialogue_choice_unavailable');
  }
  if (choice === exit.id) return menu;
  const tried = [...(before?.tried ?? [])];
  const page = (body: string, answers: Answer[] = [back], selected: Glass[] = []) => {
    const row = { identity, tried, body, answers, selected };
    if (before) ctx.db.vintner.identity.update(row);
    else ctx.db.vintner.insert(row);
    return choice;
  };
  const week = fairWeek(ctx.timestamp.microsSinceUnixEpoch);
  const entry = ctx.db.fair_entry.account.find(account);
  if (choice === WINE_MENU) return page('The inn keeps a table for wine. I’ll lend you the glasses. You do the pouring.', [
    { id: 'wine:taste', label: 'Taste a bottle.' }, { id: 'wine:mix', label: 'Blend young wines.' },
    { id: 'wine:fair', label: 'The Saturday fair.' }, { id: 'wine:shelf', label: 'See the shelf of honour.' }, exit,
  ]);
  if (choice === 'wine:shelf') {
    const winner = ctx.db.fair_shelf.week.find(week - 1);
    return page(winner ? `Last Saturday’s ribbon goes to ${winner.label}.` : 'No bottle took the ribbon last Saturday.');
  }
  if (choice === 'wine:fair') {
    if (entry && entry.week < week) {
      const winner = ctx.db.fair_shelf.week.find(entry.week)!;
      if (winner.account.isEqual(account)) {
        if (!winner.claimed) {
          service.award(VINTNER.prizeBronze);
          ctx.db.fair_shelf.week.update({ ...winner, claimed: true });
        }
        return page(`Your ${winner.bottle} took the ribbon! ${winner.verdict} Ten gold for the winner.`, [{ id: 'wine:enter', label: 'Enter this week.' }, back]);
      }
      return page(`The ${winner.bottle} took the ribbon. ${reason(winner, entry)}`, [{ id: 'wine:enter', label: 'Enter this week.' }, back]);
    }
    if (entry) return page(`I have your ${entry.bottle}. The judges sit ${judgingTime(ctx.timestamp.microsSinceUnixEpoch)}. Come back then.`);
    return page(`One bottle a week. The judges sit ${judgingTime(ctx.timestamp.microsSinceUnixEpoch)}. Stars first, then fruit, then the blend. Still level? First in wins ten gold.`, [{ id: 'wine:enter', label: 'Leave a bottle.' }, back]);
  }
  const wines = service.wines().filter(wine => youngWine(registry, wine) !== undefined);
  const eligible = (wine: Glass) => labelStars(wine.label) >= VINTNER.fairFruit
    && goodsStars(registry, wine.itemKind, wine.label) >= VINTNER.fairStars;
  const [, action, slot] = choice.split('/');
  const picked = wines.find(wine => wine.slot === slot);
  const selected = [...(before?.selected ?? [])];
  if (selected.some(old => !wines.some(wine => old.slot === wine.slot && old.itemKind === wine.itemKind && old.label === wine.label))) {
    return page('The bottles have moved. Let’s lay them out again.');
  }
  const list = (mode: string, options: Glass[]) => options.map(wine => ({ id: `wine:pick/${mode}/${wine.slot}`, label: describe(registry, wine) }));
  if (choice === 'wine:taste') return page(wines.length ? 'Which shall we open? We’ll finish the bottle here.' : 'Bring a fruit wine from the cask.', [...list('taste', wines), back]);
  if (choice === 'wine:enter') {
    return page('Bring a wine with at least three stars, from fruit with three or more. The bottle stays here for the judges.', [...list('enter', wines.filter(eligible)), back]);
  }
  if (action && !picked) return page('I can’t find that bottle. Let’s begin again.');
  if (picked && action === 'enter' && !eligible(picked)) return page('This one isn’t ready for the table.');
  if (picked && action === 'mix' && !tried.includes(picked.itemKind)) return page('Taste that fruit first.');
  if (picked) selected.push({ ...picked });
  if (action === 'taste' || action === 'enter') {
    const pour = action === 'taste';
    return page(`${describe(registry, picked!)}. ${pour ? 'Finish this bottle?' : 'Leave this bottle for good?'}`,
      [{ id: pour ? 'wine:open' : `wine:submit:${week}`, label: pour ? 'Open it.' : 'Leave it.' }, back], selected);
  }
  const first = selected[0];
  if (first && choice === 'wine:open') {
    const notes = taste(registry, first, tried), young = youngWine(registry, first)!;
    service.take(first);
    if (!tried.includes(young)) tried.push(young);
    return page(notes);
  }
  if (choice === `wine:submit:${week}` && entry && entry.week < week) {
    // Another character of the account may have won meanwhile. A new entry must not wipe out a prize nobody collected.
    const last = ctx.db.fair_shelf.week.find(entry.week);
    if (last && !last.claimed && last.account.isEqual(account)) return page('Last time’s ribbon is yours! Ask me about the fair first. Then leave the next bottle.');
  }
  if (first && eligible(first) && choice === `wine:submit:${week}` && entry?.week !== week) {
    const mark = { account, week, bottle: spokenWine(registry, first), stars: goodsStars(registry, first.itemKind, first.label),
      fruit: labelStars(first.label), blend: !!readLabel(first.label).blend };
    service.take(first);
    if (entry) ctx.db.fair_entry.account.update(mark);
    else ctx.db.fair_entry.insert(mark);
    const exhibit = { ...mark, label: describe(registry, first), claimed: false };
    const best = ctx.db.fair_shelf.week.find(week);
    if (!best) ctx.db.fair_shelf.insert({ ...exhibit, verdict: 'The only glass, and good enough for the table.' });
    else if (judge(mark, best) > 0) ctx.db.fair_shelf.week.update({ ...exhibit, verdict: reason(mark, best) });
    else ctx.db.fair_shelf.week.update({ ...best, verdict: reason(best, mark) });
    return page('I’ll keep the name covered until Saturday. Come back then for the verdict.');
  }
  if (choice.startsWith('wine:submit:')) return page(entry?.week === week
    ? 'You’ve already left a bottle this week. Keep that one.' : 'Judging has closed. Keep that one for next week.');
  const blend = blendWines(registry, selected, service.maker, service.year);
  if (choice === 'wine:pour' && blend && selected.every(wine => tried.includes(wine.itemKind))) {
    if (!service.pour(selected, blend)) return page('Make room in your bag for the blend. I haven’t opened a bottle.');
    return page(`There you are. One bottle of ${describe(registry, blend)}.`);
  }
  const more = wines.filter(wine => wineAge(registry, wine) === 1 && labelStars(wine.label) && tried.includes(wine.itemKind)
    && !selected.some(old => old.itemKind === wine.itemKind));
  const prompt = blend ? `${describe(registry, blend)}. Both leading tastes at seven tenths strength. Pour these ${selected.length} bottles into one?`
    : first ? `Start with ${describe(registry, first)}. ${more.length ? 'Which fruit will you put beside it?' : 'Taste another fruit and bring a young bottle of it.'}`
    : 'Taste each fruit first. Bring two young wines from starred fruit, each different. A third can give them another star.';
  return page(prompt, [...(blend ? [{ id: 'wine:pour', label: 'Pour them together.' }] : []),
    ...(selected.length < 3 ? list('mix', more) : []), back], selected);
}
