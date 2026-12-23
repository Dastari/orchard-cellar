import { contentDefinitionRowsHash, parseQuestDefinition } from '@orchard/sim';
import { openQuestRows, questSeals, type QuestLetters } from '@orchard/sim/quest-engine';

interface Head { readonly contentHash: string }
interface Row { readonly id: string; readonly kind: string; readonly slug: string; readonly json: string }
interface Content<H extends Head, R extends Row> { readonly head: H | null; readonly rows: readonly R[] }

/**
 * Puts the words back into the quests of the live content, so that all of Studio works with whole quests. The world sends
 * marks in their place to everybody, and hands out the words only to somebody who may write quests; for others the marks
 * stay. Design: wiki `Roadmap/Quest System`, "Letters nobody can read ahead".
 */
export class StudioQuestLetters {
  readonly #words = new Map<string, readonly string[]>();
  /** Asked for since the content last changed: what nobody could tell is not asked for again and again. */
  readonly #asked = new Set<string>();
  #rows: unknown = null;
  constructor(private readonly ask: (seals: string[]) => Promise<readonly Pick<QuestLetters, 'seal' | 'words'>[]>, private readonly arrived: () => void) {}

  open<H extends Head, R extends Row>(head: H | null, rows: readonly R[]): Content<H, R> {
    if (rows !== this.#rows) { this.#rows = rows; this.#asked.clear(); }
    const sealed = rows.filter(({ kind, json }) => kind === 'quest' && json.includes('✉'));
    if (head === null || sealed.length === 0) return { head, rows };
    // The proof that the content arrived whole is made on what was sent; what is opened then gets a proof of its own.
    if (contentDefinitionRowsHash(rows) !== head.contentHash) return { head, rows };
    const missing = [...new Set(sealed.flatMap(({ json }) => questSeals(parseQuestDefinition(json))))].filter((seal) => !this.#words.has(seal) && !this.#asked.has(seal));
    for (const seal of missing) this.#asked.add(seal);
    if (missing.length > 0) void this.ask(missing).then((found) => {
      for (const { seal, words } of found) this.#words.set(seal, words);
      if (found.length > 0 && rows === this.#rows) this.arrived();
    }, () => { /* Not for this person: the marks stay, and the world keeps the words when a quest is sent back with them. */ });
    const opened = openQuestRows(rows, (seal) => this.#words.get(seal));
    return opened === rows ? { head, rows } : { head: { ...head, contentHash: contentDefinitionRowsHash(opened) }, rows: Object.freeze(opened) };
  }
  forget(): void { this.#rows = null; this.#asked.clear(); this.#words.clear(); }
}
