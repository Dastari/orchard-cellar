import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_CHARACTER_LIMIT, CHARACTER_RESTORE_MICROS, accountOfIdentity, campConnectionId, characterIdentity, characterRestoreMicrosLeft,
  isAccountIdentity, planCharacterCreation, planCharacterDeletion, planCharacterEntry, planCharacterRestore, waitsAtCamp,
  type AccountCharacter,
} from './account-characters.js';

const account = BigInt(`0xc200${'5a'.repeat(30)}`), other = BigInt(`0xc200${'5b'.repeat(30)}`);
const people = (count: number): AccountCharacter[] => Array.from({ length: count }, (_, number) => ({ number, name: `Wren ${number}` }));

describe('character identities', () => {
  it('leaves the first character on the account and gives every other one its own', () => {
    expect(characterIdentity(account, 0)).toBe(account);
    const all = [account, other].flatMap((owner) => Array.from({ length: 256 }, (_, number) => characterIdentity(owner, number)));
    expect(new Set(all).size).toBe(512);
    expect(all.filter(isAccountIdentity)).toEqual([account, other]);
    for (const identity of all) expect(identity >> 256n).toBe(0n);
  });
  it('reads the account back from any character', () => {
    for (const number of [0, 1, 2, 255]) expect(accountOfIdentity(characterIdentity(account, number))).toBe(account);
  });
  it('leaves identities alone that are neither', () => {
    for (const identity of [0n, 1n, BigInt(`0xabcd${'00'.repeat(30)}`), BigInt(`0x0c00${'11'.repeat(30)}`), BigInt(`0x0d00${'11'.repeat(30)}`)]) {
      expect(accountOfIdentity(identity)).toBe(identity);
    }
  });
  it('refuses to make a character out of a character or an impossible number', () => {
    expect(() => characterIdentity(characterIdentity(account, 1), 2)).toThrow('not_an_account_identity');
    for (const number of [-1, 1.5, 256]) expect(() => characterIdentity(account, number)).toThrow('character_number_out_of_range');
  });
});

describe('character places', () => {
  it('allows six and never uses a number twice', () => {
    expect(planCharacterCreation([])).toEqual({ ok: true, value: 0 });
    expect(planCharacterCreation(people(ACCOUNT_CHARACTER_LIMIT - 1))).toEqual({ ok: true, value: 5 });
    expect(planCharacterCreation(people(ACCOUNT_CHARACTER_LIMIT))).toEqual({ ok: false, code: 'character_limit' });
    const one = people(6).map((person) => person.number === 5 ? { ...person, deletedAtMicros: 1n } : person);
    expect(planCharacterCreation(one)).toEqual({ ok: true, value: 6 });
    expect(planCharacterCreation([{ number: 255, name: 'Tam', deletedAtMicros: 1n }])).toEqual({ ok: false, code: 'character_numbers_used_up' });
  });
  it('deletes only with the right name and nobody in the world', () => {
    expect(planCharacterDeletion(people(2), 1, 'Wren', false)).toEqual({ ok: false, code: 'character_name_mismatch' });
    expect(planCharacterDeletion(people(2), 1, 'Wren 1', true)).toEqual({ ok: false, code: 'character_in_world' });
    expect(planCharacterDeletion(people(2), 7, 'Wren 7', false)).toEqual({ ok: false, code: 'character_not_found' });
    expect(planCharacterDeletion(people(2), 1, ' Wren 1 ', false).ok).toBe(true);
  });
  it('brings a character back within thirty days when there is a place', () => {
    const gone: AccountCharacter = { number: 1, name: 'Tam', deletedAtMicros: 1_000n };
    const list = [people(1)[0]!, gone];
    expect(planCharacterEntry(list, 1)).toEqual({ ok: false, code: 'character_deleted' });
    expect(planCharacterRestore(list, 1, 1_000n + CHARACTER_RESTORE_MICROS - 1n)).toEqual({ ok: true, value: gone });
    expect(planCharacterRestore(list, 1, 1_000n + CHARACTER_RESTORE_MICROS)).toEqual({ ok: false, code: 'character_restore_expired' });
    expect(planCharacterRestore(list, 0, 0n)).toEqual({ ok: false, code: 'character_not_deleted' });
    const full = [...people(6), { number: 6, name: 'Tam', deletedAtMicros: 1_000n }];
    expect(planCharacterRestore(full, 6, 2_000n)).toEqual({ ok: false, code: 'character_limit' });
    expect(characterRestoreMicrosLeft(people(1)[0]!, 5n)).toBe(0n);
  });
});

describe('a connection that waits at the camp', () => {
  it('is told from others by its own number', () => {
    expect(waitsAtCamp(campConnectionId(0n))).toBe(true);
    expect(waitsAtCamp(campConnectionId((1n << 128n) - 1n))).toBe(true);
    expect(campConnectionId(5n)).not.toBe(campConnectionId(6n));
    expect(campConnectionId((1n << 200n) - 1n) < 1n << 128n).toBe(true);
    expect(waitsAtCamp(0x1234n)).toBe(false);
  });
});
