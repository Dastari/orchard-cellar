/**
 * Slow work on a publication, done before the transaction that needs it (BUG-228): while a transaction runs, the clock of the world stands still.
 *
 * It holds answers of functions that look at nothing but what is handed to them. `once` gives an answer again only for exactly the same input:
 * the same text, the same object. Whatever has changed in between is worked out again where it is asked, inside the transaction. So nothing is
 * taken on trust, and a fresh `WorkAhead` gives the same result, only slower. One call owns one of these and drops it at the end; never keep it.
 */
export class WorkAhead {
  readonly #answers = new Map<string, { readonly input: readonly unknown[]; readonly answer: unknown }>();
  readonly #blobs = new Map<string, Uint8Array>();

  /** `input` must name everything `work` looks at. Only the last answer under a name is kept. */
  once<T>(name: string, input: readonly unknown[], work: () => T): T {
    const known = this.#answers.get(name);
    if (known !== undefined && known.input.length === input.length && known.input.every((value, index) => value === input[index])) return known.answer as T;
    const answer = work();
    this.#answers.set(name, { input, answer });
    return answer;
  }

  /** The bytes of a row just read: the very object read before when nothing in it differs, so that `once` knows it again. */
  blob(hash: string, bytes: Uint8Array): Uint8Array {
    const known = this.#blobs.get(hash);
    if (known !== undefined && sameBytes(known, bytes)) return known;
    this.#blobs.set(hash, bytes);
    return bytes;
  }
}

export function sameBytes(one: Uint8Array, two: Uint8Array): boolean {
  if (one === two) return true;
  if (one.byteLength !== two.byteLength) return false;
  // Four at a time: a publication is about 50 MB.
  let index = 0;
  if (one.byteOffset % 4 === 0 && two.byteOffset % 4 === 0) {
    const words = one.byteLength >>> 2, a = new Int32Array(one.buffer, one.byteOffset, words), b = new Int32Array(two.buffer, two.byteOffset, words);
    for (; index < words; index += 1) if (a[index] !== b[index]) return false;
    index *= 4;
  }
  for (; index < one.byteLength; index += 1) if (one[index] !== two[index]) return false;
  return true;
}
