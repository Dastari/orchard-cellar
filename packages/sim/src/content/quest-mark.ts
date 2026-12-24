const MARK = /^✉([0-9a-f]{16})\.(0|[1-9]\d{0,4})$/u;

/** What stands in a sealed quest in the place of its words: the seal of all of them, and which one this is. */
export function readQuestMark(text: string): { readonly seal: string; readonly index: number } | null {
  const found = MARK.exec(text);
  return found === null ? null : { seal: found[1]!, index: Number(found[2]) };
}
