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

export const overtaken = 'Somebody else went live first. Your draft is safe. Check the history before trying again.';
