/** The trial of the new look of Developer Mode (wiki: Roadmap/Developer Mode). `now` is the look of today, `glass` is
 * direction A (dark glass in a bronze rim, as the bars and slots of the game) and `timber` is direction B (smoked wood with
 * brass, as the machines of the game). Only the desk sets it, and the game has its own copy of this module, so nothing of
 * the game changes. When the owner has chosen, this switch and the other two looks go. */
export type UiStudioLook = 'now' | 'glass' | 'timber';
let look: UiStudioLook = 'now';
export const uiStudioLook = (): UiStudioLook => look;
export function setUiStudioLook(next: UiStudioLook): void { look = next; }
/** `?desk=a` and `?desk=b` in the address. */
export const readUiStudioLook = (search: string): UiStudioLook => { const asked = new URLSearchParams(search).get('desk'); return asked === 'a' ? 'glass' : asked === 'b' ? 'timber' : 'now'; };
