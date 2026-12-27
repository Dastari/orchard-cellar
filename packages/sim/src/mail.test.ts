import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { parseBalanceDefinition } from './content/definitions.js';
import type { MailContentDefinition } from './content/balance-definition.js';
import { besideMailbox, hurryParcel, letterText, mailboxKind, mailFields, parcelPost, planLetter, worldLetter } from './mail.js';
import { recipeIngredientStacks } from './recipes.js';

const registry = bootstrapContentRegistry(), mail = mailFields(registry)!, MINUTE = 60_000_000n;
const plan = (change: Partial<Parameters<typeof planLetter>[0]> = {}) => planLetter({ mail, nowMicros: 7n, balanceBronze: 5_000n, express: false, toSelf: false, friends: false, shutOut: false, friendsOnly: false, sentToday: 0, unread: 0, kept: 0, ...change });

describe('letters', () => {
  it('cost a stamp and need their minutes; express costs more and is there sooner', () => {
    expect(plan()).toEqual({ ok: true, nextBalanceBronze: 5_000n - BigInt(mail.stampBronze), arrivesMicros: 7n + BigInt(mail.minutes) * MINUTE });
    expect(plan({ express: true })).toEqual({ ok: true, nextBalanceBronze: 5_000n - BigInt(mail.stampBronze + mail.expressBronze), arrivesMicros: 7n + BigInt(mail.expressMinutes) * MINUTE });
    expect(mail.expressBronze).toBeGreaterThan(mail.stampBronze * 10);
  });
  it('go only where they are welcome, and nobody is told why not', () => {
    expect(plan({ toSelf: true })).toEqual({ ok: false, code: 'letter_to_yourself' });
    expect([plan({ shutOut: true }), plan({ shutOut: true, friends: true }), plan({ friendsOnly: true })]).toEqual(Array(3).fill({ ok: false, code: 'letter_not_taken' }));
    expect(plan({ friendsOnly: true, friends: true })).toMatchObject({ ok: true });
  });
  it('cannot be used to pester', () => {
    for (const [name, most, code] of [['sentToday', mail.mostPerDay, 'letters_most_today'], ['unread', mail.mostUnread, 'letters_unread'], ['kept', mail.mostKept, 'letters_full']] as const) {
      expect(plan({ [name]: most - 1 }), name).toMatchObject({ ok: true }); expect(plan({ [name]: most }), name).toEqual({ ok: false, code });
    }
    expect(plan({ balanceBronze: BigInt(mail.stampBronze) - 1n })).toEqual({ ok: false, code: 'insufficient_funds' });
  });
  it('are plain words', () => {
    expect(letterText('  Dear Ann, \r\n\r\n\r\n\r\ncome\tto supper.  \n', 600)).toBe('Dear Ann,\n\ncome to supper.');
    expect(letterText('Zoë says: 5 < 6 & "yes" 🍇', 600)).toBe('Zoë says: 5 < 6 & "yes" 🍇');
    for (const bad of ['', ' \n ', 'a\u0000b', 'a\u202eb', 'a\u200bb', 'x'.repeat(601), 'x'.repeat(5_000), Array(25).fill('a').join('\n')]) expect(letterText(bad, 600), JSON.stringify(bad.slice(0, 9))).toBeNull();
    expect(letterText('🍇'.repeat(600), 600)).not.toBeNull();
  });
});

describe('letters of the world', () => {
  it('fill every gap or do not go', () => {
    expect(worldLetter(mail, 'wish_done', { wish: 'A Birdbath' })).toMatchObject({ from: 'npc:willow_innkeeper', text: expect.stringContaining('A Birdbath') as string });
    expect([worldLetter(mail, 'wish_done', {}), worldLetter(mail, 'nothing', {})]).toEqual([null, null]);
  });
});

it('express brings a parcel sooner, never later', () => {
  const now = 7n, late = { nextBalanceBronze: 1_000n, arrivesMicros: now + 10n * MINUTE };
  expect(hurryParcel(mail, late, now)).toEqual({ nextBalanceBronze: 1_000n - BigInt(mail.expressBronze), arrivesMicros: now + BigInt(mail.expressMinutes) * MINUTE });
  expect(hurryParcel(mail, { ...late, arrivesMicros: now }, now)!.arrivesMicros).toBe(now); expect(hurryParcel(mail, { ...late, nextBalanceBronze: BigInt(mail.expressBronze) - 1n }, now)).toBeNull();
});

describe('mailboxes', () => {
  const homes = ['mailbox', 'mailbox_red', 'mailbox_blue', 'mailbox_green'];
  it('stand at home for letters and at the places of the content for parcels too', () => {
    expect(homes.map((id) => mailboxKind(registry, `object:${id}`))).toEqual(homes.map(() => 'box')); expect([mailboxKind(registry, 'object:village_post_box'), mailboxKind(registry, 'object:chest'), mailboxKind(registry, '')]).toEqual(['post', null, null]);
    expect(mail.boxes.length).toBeGreaterThan(1); for (const { object } of mail.boxes) expect(mailboxKind(registry, object)).toBe('post'); expect(parcelPost(registry)).not.toBeNull();
    // Nobody can pick up the one of a place.
    expect(registry.objects.get('object:village_post_box')!.components.placement).toBeUndefined();
  });
  it('can be made by anybody, and nobody can sell them on at a gain', () => {
    for (const id of homes) {
      const recipe = registry.compiled.recipes[id]!, worth = recipeIngredientStacks(recipe).reduce((sum, { itemKind, quantity }) => sum + quantity * registry.items.get(`item:${itemKind}`)!.economy.sell, 0);
      expect(registry.recipes.get(`recipe:${id}`)!.requiresKnowledge, id).not.toBe(true); expect(registry.items.get(`item:${id}`)!.economy.sell, id).toBeLessThan(worth);
      expect(registry.objects.get(`object:${id}`)!.components.sprite!.animationByState).toEqual({ default: 'base', mail: 'flag' });
    }
  });
  it('are used from beside them', () => {
    expect([0, mail.reachTiles, mail.reachTiles + 1].map((away) => besideMailbox(mail, { tileX: 5, tileY: 5 }, { tileX: 5 + away, tileY: 5 - away }))).toEqual([true, true, false]);
  });
});

it('the row says no to numbers and names that make no sense', () => {
  const row = [...registry.balances.values()].find((entry) => 'profile' in entry && entry.profile === 'mail') as MailContentDefinition, parse = (change: object) => () => parseBalanceDefinition({ ...row, fields: { ...row.fields, ...change } });
  expect(parse({})).not.toThrow();
  for (const bad of [{ expressMinutes: mail.minutes }, { stampBronze: -1 }, { mostUnread: 0 }, { letters: [{ ...mail.letters[0]!, from: 'somebody' }] }, { letters: [mail.letters[0], mail.letters[0]] }, { boxes: [{ ...mail.boxes[0]!, tileX: -1 }] }]) expect(parse(bad), JSON.stringify(bad).slice(0, 60)).toThrow();
});
