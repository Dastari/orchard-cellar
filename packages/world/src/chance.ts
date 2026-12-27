import type { SkillCheckSeedPart } from '@orchard/sim';

/* The world's own dice. What is rolled for is named by its parts (who, what, which tick), and the same parts give the same
 * roll within one step of the world. The key that goes with them belongs to the world alone: it is never sent, never
 * logged, and not in the code. A roll that every screen must be able to repeat (ground, places of a boss) does not belong here. */

export interface ChanceKey { readonly a: number; readonly b: number; readonly c: number; readonly d: number }
type Row = ChanceKey & { readonly id: number };
export interface ChanceDb { readonly chance_key: { readonly id: { find(id: number): ChanceKey | null } } }
interface ChanceStore { readonly chance_key: { insert(row: Row): unknown; readonly id: { find(id: number): ChanceKey | null; update(row: Row): unknown } } }

/** SipHash-2-4 of the text as UTF-16, a keyed hash made for exactly this: without the key its results say nothing about each
 * other. `hashSeedParts` of the simulation keeps only 32 bits on its way, so a key put in front of it would be found by trying. */
export function keyedHash({ a, b, c, d }: ChanceKey, text: string): readonly [high: number, low: number] {
  let l0 = a ^ 0x70736575, h0 = b ^ 0x736f6d65, l1 = c ^ 0x6e646f6d, h1 = d ^ 0x646f7261;
  let l2 = a ^ 0x6e657261, h2 = b ^ 0x6c796765, l3 = c ^ 0x79746573, h3 = d ^ 0x74656462;
  const rounds = (count: number): void => {
    for (let round = 0; round < count; round += 1) {
      let low = (l0 >>> 0) + (l1 >>> 0), old = l1;
      h0 = (h0 + h1 + (low > 0xffff_ffff ? 1 : 0)) | 0; l0 = low | 0;
      l1 = (l1 << 13) | (h1 >>> 19); h1 = (h1 << 13) | (old >>> 19); l1 ^= l0; h1 ^= h0;
      old = l0; l0 = h0; h0 = old;
      low = (l2 >>> 0) + (l3 >>> 0); old = l3;
      h2 = (h2 + h3 + (low > 0xffff_ffff ? 1 : 0)) | 0; l2 = low | 0;
      l3 = (l3 << 16) | (h3 >>> 16); h3 = (h3 << 16) | (old >>> 16); l3 ^= l2; h3 ^= h2;
      low = (l0 >>> 0) + (l3 >>> 0); old = l3;
      h0 = (h0 + h3 + (low > 0xffff_ffff ? 1 : 0)) | 0; l0 = low | 0;
      l3 = (l3 << 21) | (h3 >>> 11); h3 = (h3 << 21) | (old >>> 11); l3 ^= l0; h3 ^= h0;
      low = (l2 >>> 0) + (l1 >>> 0); old = l1;
      h2 = (h2 + h1 + (low > 0xffff_ffff ? 1 : 0)) | 0; l2 = low | 0;
      l1 = (l1 << 17) | (h1 >>> 15); h1 = (h1 << 17) | (old >>> 15); l1 ^= l2; h1 ^= h2;
      old = l2; l2 = h2; h2 = old;
    }
  };
  const take = (low: number, high: number): void => { l3 ^= low; h3 ^= high; rounds(2); l0 ^= low; h0 ^= high; };
  const whole = text.length - text.length % 4;
  for (let at = 0; at < whole; at += 4) {
    take(text.charCodeAt(at) | text.charCodeAt(at + 1) << 16, text.charCodeAt(at + 2) | text.charCodeAt(at + 3) << 16);
  }
  const rest = [0, 0, 0];
  for (let at = whole; at < text.length; at += 1) rest[at - whole] = text.charCodeAt(at);
  take(rest[0]! | rest[1]! << 16, rest[2]! | (text.length * 2 & 0xff) << 24);
  l2 ^= 0xff; rounds(4);
  return [(h0 ^ h1 ^ h2 ^ h3) >>> 0, (l0 ^ l1 ^ l2 ^ l3) >>> 0];
}

const written = (parts: readonly SkillCheckSeedPart[]): string => parts.map(part => `${typeof part}:${part}\0`).join('');
const keyOf = (db: ChanceDb): ChanceKey | null => db.chance_key.id.find(0);

/** The seed of a roll, for everything that takes seed parts. A new world has no key until the first connection; until then
 * the parts are the seed. */
export function chance(db: ChanceDb, parts: readonly SkillCheckSeedPart[]): readonly SkillCheckSeedPart[] {
  const key = keyOf(db);
  if (key === null) return parts;
  const [high, low] = keyedHash(key, written(parts));
  return [high, low];
}
/** The same as one number of 32 bits, for what keeps its seed in a row. */
export function chanceNumber(db: ChanceDb, parts: readonly SkillCheckSeedPart[]): number {
  return keyedHash(keyOf(db) ?? { a: 0, b: 0, c: 0, d: 0 }, written(parts))[1];
}

/** Every connection stirs the key with its own number, which is drawn at random on its own computer and shown to nobody. So
 * whoever knows some of them still does not know the key. `ctx.random` would not do: it follows from the time alone. */
export function stirChance(db: ChanceStore, connection: string, micros: bigint): void {
  const old = db.chance_key.id.find(0), key = old ?? { a: 0, b: 0, c: 0, d: 0 };
  const [b, a] = keyedHash(key, written(['first', connection, micros])), [d, c] = keyedHash(key, written(['second', connection, micros]));
  const row = { id: 0, a, b, c, d };
  if (old === null) db.chance_key.insert(row); else db.chance_key.id.update(row);
}
