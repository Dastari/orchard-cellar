/**
 * Slow work on a publication, done before the transaction that needs it (BUG-228): while a transaction runs, the clock of the world stands still.
 *
 * It holds answers of functions that look at nothing but what is handed to them. `once` gives an answer again only for exactly the same input:
 * the same text, the same object. Whatever has changed in between is worked out again where it is asked, inside the transaction. So nothing is
 * taken on trust, and a fresh `WorkAhead` gives the same result, only slower. One call owns one of these and drops it at the end; never keep it.
 */
export class WorkAhead {
  readonly #answers = new Map<string, { readonly input: readonly unknown[]; readonly answer: unknown }>();

  /** `input` must name everything `work` looks at. Only the last answer under a name is kept. */
  once<T>(name: string, input: readonly unknown[], work: () => T): T {
    const known = this.#answers.get(name);
    if (known !== undefined && known.input.length === input.length && known.input.every((value, index) => value === input[index])) return known.answer as T;
    const answer = work();
    this.#answers.set(name, { input, answer });
    return answer;
  }
}
