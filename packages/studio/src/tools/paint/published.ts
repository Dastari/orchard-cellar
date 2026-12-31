/** In the game this belongs to one account on one open page. Keep only pointers.
 * The signed-in connection must supply the history and check every restore. */
export interface Published {
  content?: {
    readonly page: string;
    readonly draft: 'items' | 'talk' | 'rules';
    readonly revision: bigint;
    readonly again: boolean;
  };
  map?: { readonly revision: number; readonly again: boolean };
}

/** When each piece of news first stood on the screen. */
const said = new WeakMap<object, number>(), READING = 1_500;
export const say = (news: object): void => { if (!said.has(news)) said.set(news, performance.now()); };
/** Whether somebody who left then had read it: a word that only flashed by as they went is still to be told. */
export const wasSaid = (news: object, left: number): boolean => { const at = said.get(news); return at !== undefined && left - at >= READING; };

/** Where a message this wide starts: in the middle of the room, or further left when a window takes up the right side. */
export const newsLeft = (room: number, wide: number, taken: number): number => Math.max(4, Math.min(Math.round((room - wide) / 2), room - taken - wide - 4));

export const overtaken = 'Somebody else went live first. Your draft is safe. Check the history before trying again.';
