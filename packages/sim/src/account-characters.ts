/** Several characters on one account. Pure rules; the world module stores the rows.
 *
 * An account identity is 256 bits and always begins with the marker `c200`. A character's identity is the account's with
 * the marker replaced by `0c` and its number, so the account can be read back from any character without a lookup, two
 * characters never clash, and no character identity can ever be a signed-in account. The first character has no number:
 * it IS the account's identity, so everything stored before characters existed already belongs to it. */
export const ACCOUNT_CHARACTER_LIMIT = 6;
/** A deleted character can be brought back for this long. */
export const CHARACTER_RESTORE_DAYS = 30;
export const CHARACTER_RESTORE_MICROS = BigInt(CHARACTER_RESTORE_DAYS) * 86_400_000_000n;

const TAIL_BITS = 240n;
const TAIL_MASK = (1n << TAIL_BITS) - 1n;
const ACCOUNT_MARKER = 0xc200n;
const CHARACTER_MARKER = 0x0c00n;
const LAST_NUMBER = 255;

export function isAccountIdentity(identity: bigint): boolean {
  return identity >> TAIL_BITS === ACCOUNT_MARKER;
}

/** Identity of an account's character. Number 0 is the first one, which keeps the account's own identity. */
export function characterIdentity(account: bigint, number: number): bigint {
  if (!isAccountIdentity(account)) throw new RangeError('not_an_account_identity');
  if (!Number.isInteger(number) || number < 0 || number > LAST_NUMBER) throw new RangeError('character_number_out_of_range');
  return number === 0 ? account : (CHARACTER_MARKER + BigInt(number)) << TAIL_BITS | account & TAIL_MASK;
}

/** The account behind any identity. Accounts, and identities that belong to nobody such as the module's, stay as they are. */
export function accountOfIdentity(identity: bigint): bigint {
  const marker = identity >> TAIL_BITS;
  return marker > CHARACTER_MARKER && marker <= CHARACTER_MARKER + BigInt(LAST_NUMBER)
    ? ACCOUNT_MARKER << TAIL_BITS | identity & TAIL_MASK
    : identity;
}

/** Which character of its account an identity is. Accounts are number 0. */
export function characterNumber(identity: bigint): number {
  const marker = identity >> TAIL_BITS;
  return marker > CHARACTER_MARKER && marker <= CHARACTER_MARKER + BigInt(LAST_NUMBER) ? Number(marker - CHARACTER_MARKER) : 0;
}

export interface AccountCharacter {
  /** 0 for the first character. Numbers are never used twice, so nothing left behind can reach a later character. */
  readonly number: number;
  readonly name: string;
  readonly deletedAtMicros?: bigint | undefined;
}
export type CharacterRefusal =
  | 'character_limit' | 'character_numbers_used_up' | 'character_not_found' | 'character_deleted'
  | 'character_not_deleted' | 'character_name_mismatch' | 'character_restore_expired' | 'character_in_world';
export type CharacterDecision<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly code: CharacterRefusal };
const refuse = (code: CharacterRefusal) => ({ ok: false, code } as const);
const accept = <T>(value: T) => ({ ok: true, value } as const);
const living = (characters: readonly AccountCharacter[]) => characters.filter(({ deletedAtMicros }) => deletedAtMicros === undefined);

/** Number for a new character. Deleted ones do not take a place, but keep their number. */
export function planCharacterCreation(characters: readonly AccountCharacter[]): CharacterDecision<number> {
  if (living(characters).length >= ACCOUNT_CHARACTER_LIMIT) return refuse('character_limit');
  const number = characters.reduce((highest, character) => Math.max(highest, character.number), -1) + 1;
  return number > LAST_NUMBER ? refuse('character_numbers_used_up') : accept(number);
}

export function planCharacterEntry(characters: readonly AccountCharacter[], number: number): CharacterDecision<AccountCharacter> {
  const character = characters.find((candidate) => candidate.number === number);
  if (character === undefined) return refuse('character_not_found');
  return character.deletedAtMicros === undefined ? accept(character) : refuse('character_deleted');
}

/** Deleting needs the name typed as it is written, and never happens to someone standing in the world. */
export function planCharacterDeletion(
  characters: readonly AccountCharacter[], number: number, typedName: string, inWorld: boolean,
): CharacterDecision<AccountCharacter> {
  const found = planCharacterEntry(characters, number);
  if (!found.ok) return found;
  if (typedName.trim() !== found.value.name) return refuse('character_name_mismatch');
  return inWorld ? refuse('character_in_world') : found;
}

export function characterRestoreMicrosLeft(character: AccountCharacter, nowMicros: bigint): bigint {
  if (character.deletedAtMicros === undefined) return 0n;
  const left = character.deletedAtMicros + CHARACTER_RESTORE_MICROS - nowMicros;
  return left > 0n ? left : 0n;
}

export function planCharacterRestore(
  characters: readonly AccountCharacter[], number: number, nowMicros: bigint,
): CharacterDecision<AccountCharacter> {
  const character = characters.find((candidate) => candidate.number === number);
  if (character === undefined) return refuse('character_not_found');
  if (character.deletedAtMicros === undefined) return refuse('character_not_deleted');
  if (characterRestoreMicrosLeft(character, nowMicros) === 0n) return refuse('character_restore_expired');
  return living(characters).length >= ACCOUNT_CHARACTER_LIMIT ? refuse('character_limit') : accept(character);
}

/** A connection whose number begins with this mark waits at the camp: nobody is put into the world until a character is
 * chosen. The client picks the number of its own connection, so nothing has to be stored before it connects, and a
 * client that knows nothing of the camp enters the world at once, as it always did. */
const CAMP_MARK = 0x43616d7057616974n; // "CampWait"
const CAMP_SHIFT = 64n;
/** What `connection_notice.kind` says about such a connection; in the world it is `motd`. */
export const CAMP_NOTICE = 'camp';
export function campConnectionId(random: bigint): bigint {
  return CAMP_MARK << CAMP_SHIFT | random & (1n << CAMP_SHIFT) - 1n;
}
export function waitsAtCamp(connectionId: bigint): boolean {
  return connectionId >> CAMP_SHIFT === CAMP_MARK;
}
